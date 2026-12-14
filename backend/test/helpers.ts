import type { BookingStatus } from "../src/constants/booking-status.js";
import type { TicketStatus } from "../src/constants/ticket-status.js";
import { TIERS, type Tier } from "../src/constants/tiers.js";
import { pool } from "../src/db/pool.js";
import { insertTickets } from "../src/db/seed.js";

export async function resetDb(): Promise<void> {
  await pool.query(
    "TRUNCATE tickets, bookings, concerts RESTART IDENTITY CASCADE",
  );
}

// A concert with exactly the stock a test needs, so sold-out cases take one or two tickets.
export async function seedConcert(
  counts: Partial<Record<Tier, number>>,
): Promise<number> {
  const inserted = await pool.query<{ id: number }>(
    `INSERT INTO concerts (name, venue, starts_at, time_zone)
     VALUES ('Test Concert', 'Test Venue', now() + interval '30 days', 'UTC')
     RETURNING id`,
  );
  const concertId = inserted.rows[0]!.id;

  for (const tier of TIERS) {
    const count = counts[tier] ?? 0;
    if (count > 0) await insertTickets(pool, concertId, tier, count);
  }
  return concertId;
}

async function count(sql: string, params: unknown[]): Promise<number> {
  const result = await pool.query<{ count: number }>(sql, params);
  return result.rows[0]!.count;
}

export function countTickets(
  concertId: number,
  status: TicketStatus,
): Promise<number> {
  return count(
    "SELECT count(*)::int AS count FROM tickets WHERE concert_id = $1 AND status = $2",
    [concertId, status],
  );
}

// Without a status, counts every booking row of the concert.
export function countBookings(
  concertId: number,
  status?: BookingStatus,
): Promise<number> {
  return status === undefined
    ? count(
        "SELECT count(*)::int AS count FROM bookings WHERE concert_id = $1",
        [concertId],
      )
    : count(
        "SELECT count(*)::int AS count FROM bookings WHERE concert_id = $1 AND status = $2",
        [concertId, status],
      );
}

export interface TicketOwnership {
  id: number;
  tier: Tier;
  status: TicketStatus;
  bookingId: string | null;
  bookingStatus: BookingStatus | null;
}

// Every ticket of the concert with the booking that owns it, for checking who got what.
export async function ticketOwnership(
  concertId: number,
): Promise<TicketOwnership[]> {
  const result = await pool.query<TicketOwnership>(
    `SELECT t.id, t.tier, t.status, t.booking_id AS "bookingId", b.status AS "bookingStatus"
     FROM tickets t LEFT JOIN bookings b ON b.id = t.booking_id
     WHERE t.concert_id = $1
     ORDER BY t.id`,
    [concertId],
  );
  return result.rows;
}
