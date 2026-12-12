import { createHash } from "node:crypto";
import { config } from "../config.js";
import { BOOKING_STATUS } from "../constants/booking-status.js";
import {
  TIER_NAMES,
  TIER_PRICES_CENTS,
  TIERS,
  type Tier,
} from "../constants/tiers.js";
import { concertExists } from "../concerts/repository.js";
import { withTransaction } from "../db/pool.js";
import { AppError, ERROR_CODE } from "../errors.js";
import { logger } from "../logger.js";
import { chargeSimulated } from "../payments/simulator.js";
import {
  type BookingView,
  type ExistingBooking,
  claimTickets,
  findBookingByKey,
  findBookingView,
  hasLiveHold,
  insertPendingBooking,
  lockBookingStatus,
  lockHeldTicketCount,
  markHeldTicketsBooked,
  releaseHeldTickets,
  setBookingStatus,
} from "./repository.js";
import type { CreateBookingBody } from "./schemas.js";

export interface CreateBookingInput {
  concertId: number;
  userId: string;
  idempotencyKey: string;
  body: CreateBookingBody;
}

// Short because a normal booking settles in milliseconds; the UI retries with the same key.
const BOOKING_IN_PROGRESS_RETRY_AFTER_SECONDS = 1;

type ClaimResult =
  | { kind: "claimed"; bookingId: string }
  | { kind: "existing"; booking: ExistingBooking };

// Items in fixed tier order, so the same request hashes the same however the JSON is
// ordered, and every claim visits tiers in the same order.
function itemsInTierOrder(
  body: CreateBookingBody,
): { tier: Tier; quantity: number }[] {
  return TIERS.flatMap((tier) =>
    body.items.filter((item) => item.tier === tier),
  );
}

// Fingerprints the request so a reused key with a different body is caught. The parsed
// body already has simulatePayment's default applied, so omitting it matches "success".
export function requestHash(
  concertId: number,
  body: CreateBookingBody,
): string {
  const normalised = JSON.stringify({
    concertId,
    items: itemsInTierOrder(body).map((item) => [item.tier, item.quantity]),
    simulatePayment: body.simulatePayment,
  });
  return createHash("sha256").update(normalised).digest("hex");
}

function totalCentsFor(body: CreateBookingBody): number {
  return body.items.reduce(
    (sum, item) => sum + TIER_PRICES_CENTS[item.tier] * item.quantity,
    0,
  );
}

export async function createBooking(
  input: CreateBookingInput,
): Promise<BookingView> {
  const { concertId, userId, idempotencyKey, body } = input;
  if (!(await concertExists(concertId))) {
    throw new AppError(
      ERROR_CODE.CONCERT_NOT_FOUND,
      "This concert does not exist.",
    );
  }
  const totalCents = totalCentsFor(body);
  const hash = requestHash(concertId, body);

  // Transaction 1 (claim) commits before anything else happens. Nothing below runs
  // inside it, so each request holds at most one pooled connection at a time.
  const claim = await withTransaction<ClaimResult>(async (client) => {
    const bookingId = await insertPendingBooking(client, {
      concertId,
      userId,
      idempotencyKey,
      requestHash: hash,
      totalCents,
    });
    if (!bookingId) {
      return {
        kind: "existing",
        booking: await findBookingByKey(client, userId, idempotencyKey),
      };
    }

    for (const item of itemsInTierOrder(body)) {
      // concertId is the one the booking row was created with, so a booking can only
      // ever hold tickets of its own concert.
      const claimed = await claimTickets(client, {
        concertId,
        tier: item.tier,
        quantity: item.quantity,
        bookingId,
        holdMinutes: config.holdDurationMinutes,
      });
      // Race: all or nothing. A short tier throws, withTransaction rolls back every
      // hold taken so far and the booking row with them, and the same key can be retried.
      if (claimed.length < item.quantity) {
        throw new AppError(
          ERROR_CODE.INSUFFICIENT_TICKETS,
          `Not enough ${TIER_NAMES[item.tier]} tickets are available right now.`,
        );
      }
    }
    return { kind: "claimed", bookingId };
  });

  if (claim.kind === "existing") {
    return resumeExistingBooking(claim.booking, hash);
  }

  // Race: payment runs with no transaction open and no pooled connection held, so a slow
  // provider cannot keep ticket rows locked or drain the pool for other buyers. The
  // tickets stay reserved by their hold, which expires on its own if this process dies.
  const payment = await chargeSimulated(totalCents, body.simulatePayment);
  return settleBooking(claim.bookingId, {
    paid: payment.ok,
    // The claim is all or nothing, so it holds exactly the quantity requested.
    expectedTickets: body.items.reduce((sum, item) => sum + item.quantity, 0),
  });
}

// A retry with a key this user already used: answer as the first request did, without
// claiming or charging again.
async function resumeExistingBooking(
  existing: ExistingBooking,
  hash: string,
): Promise<BookingView> {
  if (existing.requestHash !== hash) {
    throw new AppError(
      ERROR_CODE.IDEMPOTENCY_KEY_REUSED,
      "This Idempotency-Key was already used for a different booking request.",
    );
  }
  if (existing.status !== BOOKING_STATUS.PENDING) {
    return bookingOutcome(await findBookingView(existing.id));
  }
  // The first request is still paying and its hold is live, so it will settle shortly.
  if (await hasLiveHold(existing.id)) {
    throw new AppError(
      ERROR_CODE.BOOKING_IN_PROGRESS,
      "This booking is still being processed. Please try again in a moment.",
      { retryAfterSeconds: BOOKING_IN_PROGRESS_RETRY_AFTER_SECONDS },
    );
  }
  // Pending with a lapsed hold: the first request died or gave up. Settle decides; if the
  // original is settling right now, the booking lock makes this call return its outcome.
  return settleBooking(existing.id, null);
}

function logSimulatedRefund(bookingId: string, reason: string): void {
  logger.warn({ bookingId }, `simulated refund: ${reason}`);
}

// Transaction 2. Every path that finishes a booking comes through here, because they can
// run at the same time for one booking. `null` means a retry found a lapsed hold and no
// payment was made.
export async function settleBooking(
  bookingId: string,
  outcome: { paid: boolean; expectedTickets: number } | null,
): Promise<BookingView> {
  await withTransaction(async (client) => {
    const status = await lockBookingStatus(client, bookingId);
    if (status !== BOOKING_STATUS.PENDING) {
      // Another request settled first; its outcome stands.
      if (outcome?.paid && status !== BOOKING_STATUS.CONFIRMED) {
        logSimulatedRefund(bookingId, `booking already ${status}`);
      }
      return;
    }

    if (
      outcome?.paid &&
      (await lockHeldTicketCount(client, bookingId)) === outcome.expectedTickets
    ) {
      await markHeldTicketsBooked(client, bookingId);
      await setBookingStatus(client, bookingId, BOOKING_STATUS.CONFIRMED);
      return;
    }

    // Everything else gives back what is still held: a failed payment (so failed buyers
    // cannot hoard stock), a retry that found the hold lapsed, or a paid booking whose
    // lapsed hold was partly resold, which must never be confirmed.
    await releaseHeldTickets(client, bookingId);
    await setBookingStatus(
      client,
      bookingId,
      outcome?.paid === false
        ? BOOKING_STATUS.PAYMENT_FAILED
        : BOOKING_STATUS.EXPIRED,
    );
    if (outcome?.paid) {
      logSimulatedRefund(bookingId, "hold lapsed and tickets were resold");
    }
  });

  return bookingOutcome(await findBookingView(bookingId));
}

// Maps a settled booking to the response its first request got, so a replay with the
// same key returns the same thing.
function bookingOutcome(booking: BookingView): BookingView {
  switch (booking.status) {
    case BOOKING_STATUS.CONFIRMED:
      return booking;
    case BOOKING_STATUS.PAYMENT_FAILED:
      throw new AppError(
        ERROR_CODE.PAYMENT_FAILED,
        "The payment did not go through. No tickets were booked.",
      );
    case BOOKING_STATUS.EXPIRED:
      throw new AppError(
        ERROR_CODE.HOLD_EXPIRED,
        "Your hold on these tickets ran out before payment finished. Any charge will be refunded.",
      );
    case BOOKING_STATUS.PENDING:
      throw new Error(`booking ${booking.id} is still pending after settle`);
  }
}
