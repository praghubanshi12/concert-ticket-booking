import type pg from "pg";
import {
  BOOKING_STATUS,
  type BookingStatus,
} from "../constants/booking-status.js";
import { TICKET_STATUS } from "../constants/ticket-status.js";
import type { Tier } from "../constants/tiers.js";
import { pool } from "../db/pool.js";
import { AVAILABLE_PREDICATE } from "../tickets/repository.js";

export interface BookedTicket {
  id: number;
  tier: Tier;
  label: string;
}

export interface BookingView {
  id: string;
  concertId: number;
  status: BookingStatus;
  totalCents: number;
  createdAt: string;
  tickets: BookedTicket[];
}

export interface ExistingBooking {
  id: string;
  requestHash: string;
  status: BookingStatus;
}

// Two requests with the same Idempotency-Key at once (e.g. a double click): the unique
// (user_id, idempotency_key) constraint makes the second insert wait for the first to
// commit and then conflict. Returns null in that case instead of a second booking.
export async function insertPendingBooking(
  client: pg.ClientBase,
  booking: {
    concertId: number;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
    totalCents: number;
  },
): Promise<string | null> {
  const result = await client.query<{ id: string }>(
    `INSERT INTO bookings (concert_id, user_id, idempotency_key, request_hash, status, total_cents)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [
      booking.concertId,
      booking.userId,
      booking.idempotencyKey,
      booking.requestHash,
      BOOKING_STATUS.PENDING,
      booking.totalCents,
    ],
  );
  return result.rows[0]?.id ?? null;
}

// ON CONFLICT DO NOTHING returns no row, so read it separately. Under READ COMMITTED
// this sees the row the insert waited for.
export async function findBookingByKey(
  client: pg.ClientBase,
  userId: string,
  idempotencyKey: string,
): Promise<ExistingBooking> {
  const result = await client.query<{
    id: string;
    request_hash: string;
    status: BookingStatus;
  }>(
    `SELECT id, request_hash, status FROM bookings
     WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, idempotencyKey],
  );
  const row = result.rows[0]!;
  return { id: row.id, requestHash: row.request_hash, status: row.status };
}

// Many buyers can claim the same tier at once. FOR UPDATE locks the picked rows until the
// transaction ends, and SKIP LOCKED makes other buyers skip those rows instead of waiting,
// so no two buyers get the same ticket and nobody queues. Postgres re-checks the WHERE
// clause after locking, so a row sold a moment earlier drops out. The caller rolls back
// if fewer rows come back than requested.
export async function claimTickets(
  client: pg.ClientBase,
  claim: {
    concertId: number;
    tier: Tier;
    quantity: number;
    bookingId: string;
    holdMinutes: number;
  },
): Promise<BookedTicket[]> {
  const result = await client.query<BookedTicket>(
    `WITH picked AS (
       SELECT id FROM tickets
       WHERE concert_id = $4 AND tier = $1
         AND ${AVAILABLE_PREDICATE}
       ORDER BY id
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     UPDATE tickets t
     SET status = $6, booking_id = $3, hold_expires_at = now() + make_interval(mins => $5)
     FROM picked WHERE t.id = picked.id
     RETURNING t.id, t.tier, t.label`,
    [
      claim.tier,
      claim.quantity,
      claim.bookingId,
      claim.concertId,
      claim.holdMinutes,
      TICKET_STATUS.HELD,
    ],
  );
  return result.rows;
}

// A payment result and a retry can try to settle the same booking at once. Locking the
// booking row makes them take turns, and the later one sees the earlier outcome. Settle
// always locks the booking before its tickets, so two settles cannot deadlock.
export async function lockBookingStatus(
  client: pg.ClientBase,
  bookingId: string,
): Promise<BookingStatus> {
  const result = await client.query<{ status: BookingStatus }>(
    "SELECT status FROM bookings WHERE id = $1 FOR UPDATE",
    [bookingId],
  );
  return result.rows[0]!.status;
}

// If the hold lapsed during a slow payment and another buyer took some of the tickets,
// those rows now belong to the other booking. A count below what was claimed means this
// booking must not be confirmed.
export async function lockHeldTicketCount(
  client: pg.ClientBase,
  bookingId: string,
): Promise<number> {
  const result = await client.query(
    "SELECT id FROM tickets WHERE booking_id = $1 AND status = $2 FOR UPDATE",
    [bookingId, TICKET_STATUS.HELD],
  );
  return result.rowCount ?? 0;
}

export async function markHeldTicketsBooked(
  client: pg.ClientBase,
  bookingId: string,
): Promise<void> {
  await client.query(
    `UPDATE tickets SET status = $2, hold_expires_at = NULL
     WHERE booking_id = $1 AND status = $3`,
    [bookingId, TICKET_STATUS.BOOKED, TICKET_STATUS.HELD],
  );
}

export async function releaseHeldTickets(
  client: pg.ClientBase,
  bookingId: string,
): Promise<void> {
  await client.query(
    `UPDATE tickets SET status = $2, booking_id = NULL, hold_expires_at = NULL
     WHERE booking_id = $1 AND status = $3`,
    [bookingId, TICKET_STATUS.AVAILABLE, TICKET_STATUS.HELD],
  );
}

export async function setBookingStatus(
  client: pg.ClientBase,
  bookingId: string,
  status: BookingStatus,
): Promise<void> {
  await client.query("UPDATE bookings SET status = $2 WHERE id = $1", [
    bookingId,
    status,
  ]);
}

// True while any of the booking's held tickets is still inside its hold window.
export async function hasLiveHold(bookingId: string): Promise<boolean> {
  const result = await pool.query<{ live: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM tickets
       WHERE booking_id = $1 AND status = $2 AND hold_expires_at > now()
     ) AS live`,
    [bookingId, TICKET_STATUS.HELD],
  );
  return result.rows[0]!.live;
}

export async function findBookingView(bookingId: string): Promise<BookingView> {
  const result = await pool.query<{
    id: string;
    concert_id: number;
    status: BookingStatus;
    total_cents: number;
    created_at: Date;
    tickets: BookedTicket[];
  }>(
    `SELECT b.id, b.concert_id, b.status, b.total_cents, b.created_at,
       COALESCE(
         json_agg(json_build_object('id', t.id, 'tier', t.tier, 'label', t.label) ORDER BY t.id)
           FILTER (WHERE t.id IS NOT NULL),
         '[]'
       ) AS tickets
     FROM bookings b LEFT JOIN tickets t ON t.booking_id = b.id
     WHERE b.id = $1
     GROUP BY b.id`,
    [bookingId],
  );
  const row = result.rows[0]!;
  return {
    id: row.id,
    concertId: row.concert_id,
    status: row.status,
    totalCents: row.total_cents,
    createdAt: row.created_at.toISOString(),
    tickets: row.tickets,
  };
}

export interface UserBookingView extends BookingView {
  concertName: string;
}

// A user's bookings across all concerts, newest first, with only the tickets each booking
// still owns. A pending booking with no live hold is shown as expired, since a retry would
// settle it that way. This is a read-time view; the row itself is not rewritten.
export async function listBookingsForUser(
  userId: string,
): Promise<UserBookingView[]> {
  const result = await pool.query<{
    id: string;
    concert_id: number;
    concert_name: string;
    status: BookingStatus;
    total_cents: number;
    created_at: Date;
    tickets: BookedTicket[];
  }>(
    `SELECT b.id, b.concert_id, c.name AS concert_name, b.total_cents, b.created_at,
       CASE WHEN b.status = $2 AND count(t.id) = 0 THEN $3 ELSE b.status END AS status,
       COALESCE(
         json_agg(json_build_object('id', t.id, 'tier', t.tier, 'label', t.label) ORDER BY t.id)
           FILTER (WHERE t.id IS NOT NULL),
         '[]'
       ) AS tickets
     FROM bookings b
     JOIN concerts c ON c.id = b.concert_id
     -- Same live-hold test as hasLiveHold.
     LEFT JOIN tickets t ON t.booking_id = b.id
       AND (t.status = $4 OR (t.status = $5 AND t.hold_expires_at > now()))
     WHERE b.user_id = $1
     GROUP BY b.id, c.name
     ORDER BY b.created_at DESC, b.id`,
    [
      userId,
      BOOKING_STATUS.PENDING,
      BOOKING_STATUS.EXPIRED,
      TICKET_STATUS.BOOKED,
      TICKET_STATUS.HELD,
    ],
  );
  return result.rows.map((row) => ({
    id: row.id,
    concertId: row.concert_id,
    concertName: row.concert_name,
    status: row.status,
    totalCents: row.total_cents,
    createdAt: row.created_at.toISOString(),
    tickets: row.tickets,
  }));
}
