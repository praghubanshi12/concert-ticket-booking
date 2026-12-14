import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { config } from "../src/config.js";
import { BOOKING_STATUS } from "../src/constants/booking-status.js";
import { SIMULATED_PAYMENT } from "../src/constants/simulated-payment.js";
import { TICKET_STATUS } from "../src/constants/ticket-status.js";
import { TIER } from "../src/constants/tiers.js";
import { pool } from "../src/db/pool.js";
import { ERROR_CODE } from "../src/errors.js";
import {
  countBookings,
  countTickets,
  resetDb,
  ticketOwnership,
  seedConcert,
} from "./helpers.js";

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

type BookingResponse = Awaited<ReturnType<typeof book>>;

function isSoldOut(response: BookingResponse): boolean {
  return (
    response.status === 409 &&
    response.body.error?.code === ERROR_CODE.INSUFFICIENT_TICKETS
  );
}

// Checks shared by every race test, read from the database rather than the responses:
// - no ticket was promised to two bookings;
// - the booked rows are exactly the tickets the 201 responses listed, each owned by the
//   confirmed booking that was told it got them;
// - no ticket is left held, and every losing booking was rolled back.
// Returns each confirmed booking id with the ticket ids its response listed.
async function expectEveryTicketSoldOnce(
  concertId: number,
  responses: BookingResponse[],
): Promise<Map<string, number[]>> {
  const promised = new Map<string, number[]>();
  for (const response of responses.filter((r) => r.status === 201)) {
    const ids = (response.body.tickets as { id: number }[])
      .map((t) => t.id)
      .sort((a, b) => a - b);
    // A replay of the same booking (same Idempotency-Key) must list the same tickets.
    const earlier = promised.get(response.body.id);
    if (earlier) expect(ids).toEqual(earlier);
    promised.set(response.body.id, ids);
  }

  const promisedIds = [...promised.values()].flat();
  expect(new Set(promisedIds).size, "a ticket promised twice").toBe(
    promisedIds.length,
  );

  const tickets = await ticketOwnership(concertId);
  const booked = tickets.filter((t) => t.status === TICKET_STATUS.BOOKED);
  const expected = [...promised].flatMap(([bookingId, ids]) =>
    ids.map((id) => ({ id, bookingId })),
  );
  expect(booked.map(({ id, bookingId }) => ({ id, bookingId }))).toEqual(
    expected.sort((a, b) => a.id - b.id),
  );
  expect(
    booked.every((t) => t.bookingStatus === BOOKING_STATUS.CONFIRMED),
  ).toBe(true);
  expect(tickets.filter((t) => t.status === TICKET_STATUS.HELD)).toEqual([]);
  // Losers roll back their booking row along with the claim, so only winners remain.
  expect(await countBookings(concertId)).toBe(promised.size);
  return promised;
}

beforeEach(resetDb);
afterAll(() => pool.end());

// Each test fires its requests at once. The pool's 20 connections run them as concurrent
// transactions, the same contention several API servers would cause.
describe("double-booking under race conditions", () => {
  it("sells the last ticket exactly once", async () => {
    const concertId = await seedConcert({ [TIER.VIP]: 1 });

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
    // Without the row lock, losers fail later with HOLD_EXPIRED, so status alone would hide the bug.
    expect(responses.filter(isSoldOut)).toHaveLength(BUYERS - 1);
    const promised = await expectEveryTicketSoldOnce(concertId, responses);
    expect(promised.size).toBe(1);
  });

  it("never oversells when buyers ask for different quantities", async () => {
    const stock = 30;
    const concertId = await seedConcert({ [TIER.GA]: stock });
    // 1 to 5 tickets each: 150 asked for against 30 in stock, so claims overlap.
    const quantities = Array.from({ length: BUYERS }, (_, i) => (i % 5) + 1);

    const responses = await Promise.all(
      quantities.map((quantity, i) =>
        book(
          concertId,
          { items: [{ tier: TIER.GA, quantity }] },
          { userId: `user-${i}` },
        ),
      ),
    );

    // Each buyer gets exactly what they asked for or a clean sold-out, never part of an order.
    responses.forEach((response, i) => {
      if (response.status === 201) {
        expect(response.body.tickets, `buyer ${i}`).toHaveLength(
          quantities[i]!,
        );
      } else {
        expect(isSoldOut(response), `buyer ${i}: ${response.status}`).toBe(
          true,
        );
      }
    });
    const promised = await expectEveryTicketSoldOnce(concertId, responses);
    const sold = [...promised.values()].flat().length;
    expect(sold).toBeGreaterThan(0);
    expect(sold).toBeLessThanOrEqual(stock);
  });

  it("rolls back every tier of an order when one tier runs out", async () => {
    // VIP is claimed first, so each loser already holds two VIP tickets when GA runs out.
    // Those holds must be rolled back.
    const vipStock = BUYERS * 2;
    const concertId = await seedConcert({
      [TIER.VIP]: vipStock,
      [TIER.GA]: 1,
    });

    const responses = await Promise.all(
      Array.from({ length: BUYERS }, (_, i) =>
        book(
          concertId,
          {
            items: [
              { tier: TIER.VIP, quantity: 2 },
              { tier: TIER.GA, quantity: 1 },
            ],
          },
          { userId: `user-${i}` },
        ),
      ),
    );

    const winners = responses.filter((r) => r.status === 201);
    expect(winners).toHaveLength(1);
    expect(winners[0]!.body.tickets).toHaveLength(3);
    expect(responses.filter(isSoldOut)).toHaveLength(BUYERS - 1);
    await expectEveryTicketSoldOnce(concertId, responses);
    expect(await countTickets(concertId, TICKET_STATUS.BOOKED)).toBe(3);
    expect(await countTickets(concertId, TICKET_STATUS.AVAILABLE)).toBe(
      vipStock - 2,
    );
  });

  it("books once when the same request is sent several times at once", async () => {
    // A double click or a network retry: one user, one Idempotency-Key, sent together.
    const copies = 10;
    const concertId = await seedConcert({ [TIER.GA]: 10 });
    const idempotencyKey = randomUUID();

    const responses = await Promise.all(
      Array.from({ length: copies }, () =>
        book(
          concertId,
          { items: [{ tier: TIER.GA, quantity: 2 }] },
          { idempotencyKey },
        ),
      ),
    );

    // Each copy gets the one booking (the original or its replay) or is told to retry.
    for (const response of responses) {
      if (response.status !== 201) {
        expect(response.status).toBe(409);
        expect(response.body.error.code).toBe(ERROR_CODE.BOOKING_IN_PROGRESS);
      }
    }
    const promised = await expectEveryTicketSoldOnce(concertId, responses);
    expect(promised.size).toBe(1);
    expect(await countTickets(concertId, TICKET_STATUS.BOOKED)).toBe(2);
  });
});

describe("booking rules", () => {
  it("releases tickets when payment fails", async () => {
    const concertId = await seedConcert({ [TIER.GA]: 2 });

    const response = await book(concertId, {
      items: [{ tier: TIER.GA, quantity: 2 }],
      simulatePayment: SIMULATED_PAYMENT.FAILURE,
    });

    expect(response.status).toBe(402);
    expect(response.body.error.code).toBe(ERROR_CODE.PAYMENT_FAILED);
    expect(await countTickets(concertId, TICKET_STATUS.AVAILABLE)).toBe(2);
    expect(await countBookings(concertId, BOOKING_STATUS.PAYMENT_FAILED)).toBe(
      1,
    );
  });

  it("rejects a reused idempotency key with a different body", async () => {
    const concertId = await seedConcert({ [TIER.GA]: 5 });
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
    expect(await countTickets(concertId, TICKET_STATUS.BOOKED)).toBe(1);
  });

  it("rejects an out-of-range quantity", async () => {
    const concertId = await seedConcert({ [TIER.GA]: 20 });

    for (const quantity of [0, config.maxQuantityPerTier + 1]) {
      const response = await book(concertId, {
        items: [{ tier: TIER.GA, quantity }],
      });

      expect(response.status, `quantity ${quantity}`).toBe(400);
      expect(response.body.error.code).toBe(ERROR_CODE.VALIDATION_ERROR);
    }
    expect(await countBookings(concertId)).toBe(0);
  });
});
