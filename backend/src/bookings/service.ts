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

// A booking normally settles in milliseconds, so a short wait is enough.
const BOOKING_IN_PROGRESS_RETRY_AFTER_SECONDS = 1;

type ClaimResult =
  | { kind: "claimed"; bookingId: string }
  | { kind: "existing"; booking: ExistingBooking };

// Fixed tier order: the hash ignores JSON order, and every claim locks tiers in the same order.
function itemsInTierOrder(
  body: CreateBookingBody,
): { tier: Tier; quantity: number }[] {
  return TIERS.flatMap((tier) =>
    body.items.filter((item) => item.tier === tier),
  );
}

// Detects a reused Idempotency-Key with a different body. simulatePayment is already
// defaulted, so leaving it out hashes the same as "success".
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

  // Transaction 1: claim the tickets and commit before paying.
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
      const claimed = await claimTickets(client, {
        concertId,
        tier: item.tier,
        quantity: item.quantity,
        bookingId,
        holdMinutes: config.holdDurationMinutes,
      });
      // All or nothing: a short tier throws, which rolls back every hold taken so far
      // and the booking row, so the same key can be retried.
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

  // Pay outside any transaction so a slow provider cannot keep rows locked or tie up the
  // pool. The hold keeps the tickets reserved, and it expires on its own if this process dies.
  const payment = await chargeSimulated(totalCents, body.simulatePayment);
  return settleBooking(claim.bookingId, {
    paid: payment.ok,
    expectedTickets: body.items.reduce((sum, item) => sum + item.quantity, 0),
  });
}

// A retry with a key this user already used: return the original outcome without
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
  // The first request is still paying, so ask the client to retry shortly.
  if (await hasLiveHold(existing.id)) {
    throw new AppError(
      ERROR_CODE.BOOKING_IN_PROGRESS,
      "This booking is still being processed. Please try again in a moment.",
      { retryAfterSeconds: BOOKING_IN_PROGRESS_RETRY_AFTER_SECONDS },
    );
  }
  // The hold lapsed, so the first request died or gave up. If it is settling right now,
  // the booking lock makes this call wait and return the same result.
  return settleBooking(existing.id, null);
}

function logSimulatedRefund(bookingId: string, reason: string): void {
  logger.warn({ bookingId }, `simulated refund: ${reason}`);
}

// Transaction 2: settle. Every path that finishes a booking goes through here, since more
// than one can run for the same booking at once. A null outcome means a retry found the
// hold lapsed and nothing was charged.
export async function settleBooking(
  bookingId: string,
  outcome: { paid: boolean; expectedTickets: number } | null,
): Promise<BookingView> {
  await withTransaction(async (client) => {
    const status = await lockBookingStatus(client, bookingId);
    if (status !== BOOKING_STATUS.PENDING) {
      // Already settled by another request; that outcome stands.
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

    // Otherwise release whatever is still held: the payment failed, the hold lapsed, or
    // some tickets were resold after the hold lapsed. None of these can be confirmed.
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

// Returns the same response the first request got, so replays match.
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
