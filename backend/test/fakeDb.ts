import { randomUUID } from "node:crypto";
import {
  BOOKING_STATUS,
  type BookingStatus,
} from "../src/constants/booking-status.js";
import {
  TICKET_STATUS,
  type TicketStatus,
} from "../src/constants/ticket-status.js";
import { TIERS, type Tier } from "../src/constants/tiers.js";
import type {
  BookedTicket,
  BookingView,
  ExistingBooking,
} from "../src/bookings/repository.js";

// In-memory stand-in for the booking tables, so the tests need no database. It replaces
// withTransaction, concertExists and the booking repository; the routes, validation,
// service and payment simulator above them run unchanged.
//
// What this cannot prove: Postgres row locking (FOR UPDATE SKIP LOCKED). A fake claim runs
// without an await between picking and holding a ticket, so on Node's single thread it is
// atomic by construction. The race test below checks the service's all-or-nothing flow and
// error codes under 50 interleaved requests, not the SQL lock.

interface FakeTicket {
  id: number;
  concertId: number;
  tier: Tier;
  label: string;
  status: TicketStatus;
  bookingId: string | null;
  holdExpiresAt: number | null;
}

interface FakeBooking {
  id: string;
  concertId: number;
  userId: string;
  idempotencyKey: string;
  requestHash: string;
  status: BookingStatus;
  totalCents: number;
  createdAt: Date;
}

// Each change pushes its own undo, so a rollback reverts only this transaction's writes
// even when other requests changed the store in between.
interface FakeTransaction {
  undo: (() => void)[];
}

const store = {
  concertIds: new Set<number>(),
  tickets: [] as FakeTicket[],
  bookings: new Map<string, FakeBooking>(),
  nextConcertId: 1,
  nextTicketId: 1,
};

export function resetFakeDb(): void {
  store.concertIds.clear();
  store.tickets = [];
  store.bookings.clear();
  store.nextConcertId = 1;
  store.nextTicketId = 1;
}

// A concert with exactly the stock a test needs, so sold-out cases take one or two tickets.
export function seedConcert(counts: Partial<Record<Tier, number>>): number {
  const concertId = store.nextConcertId++;
  store.concertIds.add(concertId);
  for (const tier of TIERS) {
    for (let n = 1; n <= (counts[tier] ?? 0); n++) {
      store.tickets.push({
        id: store.nextTicketId++,
        concertId,
        tier,
        label: `${tier}-${n}`,
        status: TICKET_STATUS.AVAILABLE,
        bookingId: null,
        holdExpiresAt: null,
      });
    }
  }
  return concertId;
}

export function countTickets(concertId: number, status: TicketStatus): number {
  return store.tickets.filter(
    (t) => t.concertId === concertId && t.status === status,
  ).length;
}

export function countBookings(
  concertId: number,
  status?: BookingStatus,
): number {
  return [...store.bookings.values()].filter(
    (b) => b.concertId === concertId && (!status || b.status === status),
  ).length;
}

function txOf(client: unknown): FakeTransaction {
  return client as FakeTransaction;
}

// Changes a ticket and records how to put it back.
function updateTicket(
  tx: FakeTransaction,
  ticket: FakeTicket,
  change: Partial<FakeTicket>,
): void {
  const before = { ...ticket };
  Object.assign(ticket, change);
  tx.undo.push(() => Object.assign(ticket, before));
}

function isAvailable(ticket: FakeTicket, now: number): boolean {
  return (
    ticket.status === TICKET_STATUS.AVAILABLE ||
    (ticket.status === TICKET_STATUS.HELD && (ticket.holdExpiresAt ?? 0) < now)
  );
}

function ticketsOf(bookingId: string): BookedTicket[] {
  return store.tickets
    .filter((t) => t.bookingId === bookingId)
    .map((t) => ({ id: t.id, tier: t.tier, label: t.label }));
}

// --- replaces db/pool.ts ---

export async function withTransaction<T>(
  fn: (client: FakeTransaction) => Promise<T>,
): Promise<T> {
  const tx: FakeTransaction = { undo: [] };
  try {
    return await fn(tx);
  } catch (err) {
    for (const undo of tx.undo.reverse()) undo();
    throw err;
  }
}

// --- replaces concerts/repository.ts ---

export async function concertExists(concertId: number): Promise<boolean> {
  return store.concertIds.has(concertId);
}

// --- replaces bookings/repository.ts ---

export async function insertPendingBooking(
  client: unknown,
  booking: {
    concertId: number;
    userId: string;
    idempotencyKey: string;
    requestHash: string;
    totalCents: number;
  },
): Promise<string | null> {
  for (const existing of store.bookings.values()) {
    if (
      existing.userId === booking.userId &&
      existing.idempotencyKey === booking.idempotencyKey
    ) {
      return null;
    }
  }
  const id = randomUUID();
  store.bookings.set(id, {
    ...booking,
    id,
    status: BOOKING_STATUS.PENDING,
    createdAt: new Date(),
  });
  txOf(client).undo.push(() => store.bookings.delete(id));
  return id;
}

export async function findBookingByKey(
  _client: unknown,
  userId: string,
  idempotencyKey: string,
): Promise<ExistingBooking> {
  const booking = [...store.bookings.values()].find(
    (b) => b.userId === userId && b.idempotencyKey === idempotencyKey,
  )!;
  return {
    id: booking.id,
    requestHash: booking.requestHash,
    status: booking.status,
  };
}

export async function claimTickets(
  client: unknown,
  claim: {
    concertId: number;
    tier: Tier;
    quantity: number;
    bookingId: string;
    holdMinutes: number;
  },
): Promise<BookedTicket[]> {
  const now = Date.now();
  const picked = store.tickets
    .filter(
      (t) =>
        t.concertId === claim.concertId &&
        t.tier === claim.tier &&
        isAvailable(t, now),
    )
    .slice(0, claim.quantity);
  for (const ticket of picked) {
    updateTicket(txOf(client), ticket, {
      status: TICKET_STATUS.HELD,
      bookingId: claim.bookingId,
      holdExpiresAt: now + claim.holdMinutes * 60_000,
    });
  }
  return picked.map((t) => ({ id: t.id, tier: t.tier, label: t.label }));
}

export async function lockBookingStatus(
  _client: unknown,
  bookingId: string,
): Promise<BookingStatus> {
  return store.bookings.get(bookingId)!.status;
}

export async function lockHeldTicketCount(
  _client: unknown,
  bookingId: string,
): Promise<number> {
  return store.tickets.filter(
    (t) => t.bookingId === bookingId && t.status === TICKET_STATUS.HELD,
  ).length;
}

export async function markHeldTicketsBooked(
  client: unknown,
  bookingId: string,
): Promise<void> {
  for (const ticket of store.tickets) {
    if (
      ticket.bookingId === bookingId &&
      ticket.status === TICKET_STATUS.HELD
    ) {
      updateTicket(txOf(client), ticket, {
        status: TICKET_STATUS.BOOKED,
        holdExpiresAt: null,
      });
    }
  }
}

export async function releaseHeldTickets(
  client: unknown,
  bookingId: string,
): Promise<void> {
  for (const ticket of store.tickets) {
    if (
      ticket.bookingId === bookingId &&
      ticket.status === TICKET_STATUS.HELD
    ) {
      updateTicket(txOf(client), ticket, {
        status: TICKET_STATUS.AVAILABLE,
        bookingId: null,
        holdExpiresAt: null,
      });
    }
  }
}

export async function setBookingStatus(
  client: unknown,
  bookingId: string,
  status: BookingStatus,
): Promise<void> {
  const booking = store.bookings.get(bookingId)!;
  const before = booking.status;
  booking.status = status;
  txOf(client).undo.push(() => (booking.status = before));
}

export async function hasLiveHold(bookingId: string): Promise<boolean> {
  const now = Date.now();
  return store.tickets.some(
    (t) =>
      t.bookingId === bookingId &&
      t.status === TICKET_STATUS.HELD &&
      (t.holdExpiresAt ?? 0) > now,
  );
}

export async function findBookingView(bookingId: string): Promise<BookingView> {
  const booking = store.bookings.get(bookingId)!;
  return {
    id: booking.id,
    concertId: booking.concertId,
    status: booking.status,
    totalCents: booking.totalCents,
    createdAt: booking.createdAt.toISOString(),
    tickets: ticketsOf(bookingId),
  };
}
