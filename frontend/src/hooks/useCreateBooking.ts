import { useEffect, useReducer, useRef } from "react";
import { createBooking, toApiError, type ApiError } from "../api";
import {
  DEFAULT_RETRY_AFTER_SECONDS,
  IN_PROGRESS_JITTER_MS,
  IN_PROGRESS_MAX_DELAY_MS,
  MAX_IN_PROGRESS_WAIT_MS,
} from "../config";
import { sameBody } from "../selection";
import { ERROR_CODE, type BookingView, type CreateBookingBody } from "../types";

// Client side of the double-booking protection. This is the only code that creates, keeps
// or discards an idempotency key, and the only caller of createBooking.

export type BookingAttempt =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "waiting"; retryAfterSeconds: number }
  | { kind: "booked"; booking: BookingView }
  // No answer, or one that does not say whether it booked. Retry reuses the key.
  | { kind: "outcomeUnknown"; error: ApiError }
  | { kind: "paymentFailed"; error: ApiError }
  // Refused (not enough tickets, hold lapsed, bad request); the buyer adjusts the order.
  | { kind: "rejected"; error: ApiError };

export type SettledAttempt = Exclude<
  BookingAttempt,
  { kind: "idle" } | { kind: "submitting" } | { kind: "waiting" }
>;

type BookingEvent =
  | { type: "send" }
  | { type: "wait"; retryAfterSeconds: number }
  | { type: "settle"; outcome: SettledAttempt }
  | { type: "reset" };

const IDLE: BookingAttempt = { kind: "idle" };

// A response only applies while its request is still running, so a late answer cannot
// overwrite a reset.
export function bookingAttemptReducer(
  state: BookingAttempt,
  event: BookingEvent,
): BookingAttempt {
  switch (event.type) {
    case "send":
      return { kind: "submitting" };
    case "wait":
      return state.kind === "submitting"
        ? { kind: "waiting", retryAfterSeconds: event.retryAfterSeconds }
        : state;
    case "settle":
      return state.kind === "submitting" ? event.outcome : state;
    case "reset":
      return IDLE;
  }
}

// When the outcome is unknown, the same key has to be resent so the server replays the
// result instead of booking twice.
function isOutcomeUnknown(error: ApiError): boolean {
  return (
    error.status === 0 ||
    error.status >= 500 ||
    error.code === ERROR_CODE.UNEXPECTED_RESPONSE
  );
}

interface InProgressWait {
  // When the first BOOKING_IN_PROGRESS for this key arrived.
  since: number | null;
  count: number;
}

const NO_WAIT: InProgressWait = { since: null, count: 0 };

// Backoff for BOOKING_IN_PROGRESS: Retry-After doubled each time, capped, plus jitter so
// tabs do not retry in lockstep. Returns null once MAX_IN_PROGRESS_WAIT_MS has passed.
function nextInProgressWait(
  wait: InProgressWait,
  error: ApiError,
): { delayMs: number; next: InProgressWait } | null {
  const now = Date.now();
  const since = wait.since ?? now;
  if (now - since > MAX_IN_PROGRESS_WAIT_MS) return null;
  const base = (error.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS) * 1000;
  const delayMs =
    Math.min(base * 2 ** wait.count, IN_PROGRESS_MAX_DELAY_MS) +
    Math.random() * IN_PROGRESS_JITTER_MS;
  return { delayMs, next: { since, count: wait.count + 1 } };
}

export function useCreateBooking(
  concertId: number,
  userId: string,
  callbacks: {
    onSettled(outcome: SettledAttempt): void;
    onBusyChange(busy: boolean): void;
  },
): {
  attempt: BookingAttempt;
  submit(body: CreateBookingBody): void;
  retry(): void;
  reset(): void;
} {
  const [attempt, dispatch] = useReducer(bookingAttemptReducer, IDLE);
  // One key per request body; the server rejects a reused key with a different body (422).
  const keyRef = useRef<string | null>(null);
  const bodyRef = useRef<CreateBookingBody | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitRef = useRef<InProgressWait>(NO_WAIT);
  const { onSettled, onBusyChange } = callbacks;

  // Unmounting stops waiting for the response, but the server still finishes the request.
  // That is why the concert and user switchers are disabled while a booking is busy.
  useEffect(() => stopPending, []);

  // Uses refs only, so the copy captured by the unmount effect stays valid.
  function stopPending() {
    abortRef.current?.abort();
    abortRef.current = null;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
  }

  const discardKey = () => {
    keyRef.current = null;
    bodyRef.current = null;
    waitRef.current = NO_WAIT;
  };

  const settle = (outcome: SettledAttempt) => {
    dispatch({ type: "settle", outcome });
    onBusyChange(false);
    onSettled(outcome);
  };

  const scheduleInProgressRetry = (error: ApiError) => {
    const wait = nextInProgressWait(waitRef.current, error);
    if (wait === null) {
      // Give up waiting but keep the key: a later Retry still cannot book twice.
      waitRef.current = NO_WAIT;
      settle({ kind: "outcomeUnknown", error });
      return;
    }
    waitRef.current = wait.next;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      send();
    }, wait.delayMs);
    dispatch({
      type: "wait",
      retryAfterSeconds: Math.round(wait.delayMs / 1000),
    });
  };

  // Reads the key and body from refs at send time, never from a stale closure.
  const send = () => {
    const key = keyRef.current;
    const body = bodyRef.current;
    if (key === null || body === null) return;
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: "send" });
    onBusyChange(true);
    createBooking(concertId, userId, key, body, controller.signal).then(
      (booking) => {
        if (controller.signal.aborted) return;
        abortRef.current = null;
        discardKey();
        settle({ kind: "booked", booking });
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        abortRef.current = null;
        const error = toApiError(err);
        if (error.code === ERROR_CODE.BOOKING_IN_PROGRESS) {
          scheduleInProgressRetry(error);
          return;
        }
        if (isOutcomeUnknown(error)) {
          settle({ kind: "outcomeUnknown", error });
          return;
        }
        discardKey();
        settle({
          kind:
            error.code === ERROR_CODE.PAYMENT_FAILED
              ? "paymentFailed"
              : "rejected",
          error,
        });
      },
    );
  };

  // Checks refs rather than `attempt`, which can lag a render, so a double click sends
  // only one request.
  const isBusy = () => abortRef.current !== null || timerRef.current !== null;

  const submit = (body: CreateBookingBody) => {
    if (isBusy()) return;
    // A poll can lower the quantity without any handler running, so compare bodies here.
    if (bodyRef.current !== null && !sameBody(body, bodyRef.current)) {
      discardKey();
    }
    if (keyRef.current === null) {
      keyRef.current = crypto.randomUUID();
      bodyRef.current = body;
    }
    send();
  };

  const retry = () => {
    if (isBusy()) return;
    send();
  };

  const reset = () => {
    stopPending();
    discardKey();
    dispatch({ type: "reset" });
    onBusyChange(false);
  };

  return { attempt, submit, retry, reset };
}
