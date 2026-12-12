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
import { resetDb, seedConcert } from "./helpers.js";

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

async function countRows(sql: string, params: unknown[]): Promise<number> {
  const result = await pool.query<{ count: string }>(sql, params);
  return Number(result.rows[0]!.count);
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe("POST /api/concerts/:concertId/bookings", () => {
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
    const soldOut = responses.filter(
      (r) =>
        r.status === 409 &&
        r.body.error?.code === ERROR_CODE.INSUFFICIENT_TICKETS,
    );
    expect(soldOut).toHaveLength(BUYERS - 1);

    expect(
      await countRows(
        "SELECT count(*) FROM tickets WHERE concert_id = $1 AND status = $2",
        [concertId, TICKET_STATUS.BOOKED],
      ),
    ).toBe(1);
    expect(
      await countRows(
        "SELECT count(*) FROM bookings WHERE concert_id = $1 AND status = $2",
        [concertId, BOOKING_STATUS.CONFIRMED],
      ),
    ).toBe(1);
  });

  it("releases tickets when payment fails", async () => {
    const concertId = await seedConcert({ [TIER.GA]: 2 });

    const response = await book(concertId, {
      items: [{ tier: TIER.GA, quantity: 2 }],
      simulatePayment: SIMULATED_PAYMENT.FAILURE,
    });

    expect(response.status).toBe(402);
    expect(response.body.error.code).toBe(ERROR_CODE.PAYMENT_FAILED);
    expect(
      await countRows(
        "SELECT count(*) FROM tickets WHERE concert_id = $1 AND status = $2 AND booking_id IS NULL",
        [concertId, TICKET_STATUS.AVAILABLE],
      ),
    ).toBe(2);
    expect(
      await countRows(
        "SELECT count(*) FROM bookings WHERE concert_id = $1 AND status = $2",
        [concertId, BOOKING_STATUS.PAYMENT_FAILED],
      ),
    ).toBe(1);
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
    expect(
      await countRows(
        "SELECT count(*) FROM tickets WHERE concert_id = $1 AND status = $2",
        [concertId, TICKET_STATUS.BOOKED],
      ),
    ).toBe(1);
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
    expect(
      await countRows("SELECT count(*) FROM bookings WHERE concert_id = $1", [
        concertId,
      ]),
    ).toBe(0);
  });
});
