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

// The client half of the double-booking guarantee, kept in one file. It is the only code
// that creates, keeps or discards an idempotency key, and the only caller of createBooking.

export type BookingAttempt =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "waiting"; retryAfterSeconds: number }
  | { kind: "booked"; booking: BookingView }
  // No answer, or one that does not say whether the booking happened. Retry resends the key.
  | { kind: "outcomeUnknown"; error: ApiError }
  // The simulated payment was declined and the tickets were released.
  | { kind: "paymentFailed"; error: ApiError }
  // Refused before payment (fewer tickets left, hold lapsed, a bad request): the buyer
  // fixes it on the order page.
  | { kind: "rejected"; error: ApiError };

// The request is over and the panel can react.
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

// Every transition in one pure function. A response can only land on a request that is
// still running, so a late answer can never overwrite a reset.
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

// No answer, or one that does not say whether the booking happened: the same key must be
// sent again, so the server can replay the result instead of booking twice.
function isOutcomeUnknown(error: ApiError): boolean {
  return (
    error.status === 0 ||
    error.status >= 500 ||
    error.code === ERROR_CODE.UNEXPECTED_RESPONSE
  );
}

interface InProgressWait {
  // When the first BOOKING_IN_PROGRESS for the current key arrived.
  since: number | null;
  count: number;
}

const NO_WAIT: InProgressWait = { since: null, count: 0 };

// The delay before re-sending, or null once the wait has gone past MAX_IN_PROGRESS_WAIT_MS.
// Wait n (from 0) is Retry-After doubled n times, capped, plus jitter, so tabs that hit the
// same in-progress booking after an API restart do not retry in lockstep. The server ends
// the wait itself once the hold lapses; the cap means the client does not depend on that.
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
  // The key belongs to one request body: the server answers the same key with a different
  // body with 422 IDEMPOTENCY_KEY_REUSED.
  const keyRef = useRef<string | null>(null);
  const bodyRef = useRef<CreateBookingBody | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitRef = useRef<InProgressWait>(NO_WAIT);
  const { onSettled, onBusyChange } = callbacks;

  // Unmounting (concert or user switch remounts the panel) stops the timer and stops
  // waiting for the response. The server still finishes the request, which is why the
  // switchers are disabled while a booking is busy.
  useEffect(() => stopPending, []);

  // Refs only, so the copy the unmount effect captured on first render still works.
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

  // Always sends the stored body with the stored key, read from refs at send time, never
  // from a closure captured before a wait.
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

  // The guard reads refs, not `attempt`: refs change in the same tick as the click, while
  // `attempt` seen by a handler can lag a render. A double click sends one request.
  const isBusy = () => abortRef.current !== null || timerRef.current !== null;

  const submit = (body: CreateBookingBody) => {
    if (isBusy()) return;
    // The body can change with no handler running (a poll lowers the shown quantity), so
    // the check happens here, not only in the stepper handlers.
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
