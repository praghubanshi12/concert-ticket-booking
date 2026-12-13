import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { config } from "../src/config.js";
import { BOOKING_STATUS } from "../src/constants/booking-status.js";
import { SIMULATED_PAYMENT } from "../src/constants/simulated-payment.js";
import { TICKET_STATUS } from "../src/constants/ticket-status.js";
import { TIER } from "../src/constants/tiers.js";
import { ERROR_CODE } from "../src/errors.js";
import {
  countBookings,
  countTickets,
  resetFakeDb,
  seedConcert,
} from "./fakeDb.js";

// The database layer is swapped for the in-memory fake in fakeDb.ts; see its header for
// what that does and does not prove.
vi.mock("../src/db/pool.js", async (importOriginal) => {
  const fake = await import("./fakeDb.js");
  return {
    ...(await importOriginal<object>()),
    withTransaction: fake.withTransaction,
  };
});
vi.mock("../src/concerts/repository.js", async (importOriginal) => {
  const fake = await import("./fakeDb.js");
  return {
    ...(await importOriginal<object>()),
    concertExists: fake.concertExists,
  };
});
vi.mock("../src/bookings/repository.js", async (importOriginal) => {
  const fake = await import("./fakeDb.js");
  return {
    ...(await importOriginal<object>()),
    insertPendingBooking: fake.insertPendingBooking,
    findBookingByKey: fake.findBookingByKey,
    claimTickets: fake.claimTickets,
    lockBookingStatus: fake.lockBookingStatus,
    lockHeldTicketCount: fake.lockHeldTicketCount,
    markHeldTicketsBooked: fake.markHeldTicketsBooked,
    releaseHeldTickets: fake.releaseHeldTickets,
    setBookingStatus: fake.setBookingStatus,
    hasLiveHold: fake.hasLiveHold,
    findBookingView: fake.findBookingView,
  };
});

const app = createApp();
const BUYERS = 50;

function book(
  concertId: number,
  body: object,
  { userId = "user-1", idempotencyKey = randomUUID() } = {},
) {
  return request(app)
    .post(`/api/concerts/${concertId}/bookings`)
    .set("X-User-Id", userId)
    .set("Idempotency-Key", idempotencyKey)
    .send(body);
}

beforeEach(resetFakeDb);

describe("POST /api/concerts/:concertId/bookings", () => {
  it("sells the last ticket exactly once", async () => {
    const concertId = seedConcert({ [TIER.VIP]: 1 });

    const responses = await Promise.all(
      Array.from({ length: BUYERS }, (_, i) =>
        book(
          concertId,
          { items: [{ tier: TIER.VIP, quantity: 1 }] },
          { userId: `user-${i}` },
        ),
      ),
    );

    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    const soldOut = responses.filter(
      (r) =>
        r.status === 409 &&
        r.body.error?.code === ERROR_CODE.INSUFFICIENT_TICKETS,
    );
    expect(soldOut).toHaveLength(BUYERS - 1);
    expect(countTickets(concertId, TICKET_STATUS.BOOKED)).toBe(1);
    expect(countBookings(concertId, BOOKING_STATUS.CONFIRMED)).toBe(1);
    // A buyer who lost rolls back their booking row, as the real claim transaction does.
    expect(countBookings(concertId)).toBe(1);
  });

  it("releases tickets when payment fails", async () => {
    const concertId = seedConcert({ [TIER.GA]: 2 });

    const response = await book(concertId, {
      items: [{ tier: TIER.GA, quantity: 2 }],
      simulatePayment: SIMULATED_PAYMENT.FAILURE,
    });

    expect(response.status).toBe(402);
    expect(response.body.error.code).toBe(ERROR_CODE.PAYMENT_FAILED);
    expect(countTickets(concertId, TICKET_STATUS.AVAILABLE)).toBe(2);
    expect(countBookings(concertId, BOOKING_STATUS.PAYMENT_FAILED)).toBe(1);
  });

  it("rejects a reused idempotency key with a different body", async () => {
    const concertId = seedConcert({ [TIER.GA]: 5 });
    const idempotencyKey = randomUUID();
    const bookGa = (quantity: number) =>
      book(
        concertId,
        { items: [{ tier: TIER.GA, quantity }] },
        { idempotencyKey },
      );

    expect((await bookGa(1)).status).toBe(201);
    const reused = await bookGa(2);

    expect(reused.status).toBe(422);
    expect(reused.body.error.code).toBe(ERROR_CODE.IDEMPOTENCY_KEY_REUSED);
    expect(countTickets(concertId, TICKET_STATUS.BOOKED)).toBe(1);
  });

  it("rejects an out-of-range quantity", async () => {
    const concertId = seedConcert({ [TIER.GA]: 20 });

    for (const quantity of [0, config.maxQuantityPerTier + 1]) {
      const response = await book(concertId, {
        items: [{ tier: TIER.GA, quantity }],
      });

      expect(response.status, `quantity ${quantity}`).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODE.VALIDATION_ERROR);
    }
    expect(countBookings(concertId)).toBe(0);
  });
});
