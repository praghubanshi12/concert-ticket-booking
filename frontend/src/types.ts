// Hand-written mirror of the backend contract. When one of these backend files changes,
// change this file too: backend/src/bookings/schemas.ts, backend/src/concerts/repository.ts,
// backend/src/tickets/repository.ts, backend/src/bookings/repository.ts, backend/src/errors.ts
// and the constants in backend/src/constants/.

export const TIER = Object.freeze({
  VIP: "VIP",
  FRONT_ROW: "FRONT_ROW",
  GA: "GA",
} as const);
export type TierId = (typeof TIER)[keyof typeof TIER];
export const TIERS: readonly TierId[] = Object.freeze(Object.values(TIER));

export const TIER_NAMES: Readonly<Record<TierId, string>> = Object.freeze({
  [TIER.VIP]: "VIP",
  [TIER.FRONT_ROW]: "Front Row",
  [TIER.GA]: "General Admission",
});

export const BOOKING_STATUS = Object.freeze({
  PENDING: "pending",
  CONFIRMED: "confirmed",
  PAYMENT_FAILED: "payment_failed",
  EXPIRED: "expired",
} as const);
export type BookingStatus =
  (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];

export const SIMULATED_PAYMENT = Object.freeze({
  SUCCESS: "success",
  FAILURE: "failure",
} as const);
export type SimulatedPayment =
  (typeof SIMULATED_PAYMENT)[keyof typeof SIMULATED_PAYMENT];

// Server codes, plus two the client makes up when there is no usable error body.
export const ERROR_CODE = Object.freeze({
  VALIDATION_ERROR: "VALIDATION_ERROR",
  PAYMENT_FAILED: "PAYMENT_FAILED",
  CONCERT_NOT_FOUND: "CONCERT_NOT_FOUND",
  INSUFFICIENT_TICKETS: "INSUFFICIENT_TICKETS",
  HOLD_EXPIRED: "HOLD_EXPIRED",
  BOOKING_IN_PROGRESS: "BOOKING_IN_PROGRESS",
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  NOT_FOUND: "NOT_FOUND",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  NETWORK_ERROR: "NETWORK_ERROR",
  UNEXPECTED_RESPONSE: "UNEXPECTED_RESPONSE",
} as const);

export interface Concert {
  id: number;
  name: string;
  venue: string;
  // UTC ISO 8601.
  startsAt: string;
  // IANA zone of the venue, e.g. "Europe/London".
  timeZone: string;
}

export interface AvailableTicket {
  id: number;
  label: string;
}

export interface TierAvailability {
  tier: TierId;
  priceCents: number;
  available: number;
  tickets: AvailableTicket[];
}

export interface BookedTicket {
  id: number;
  tier: TierId;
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

export interface UserBookingView extends BookingView {
  concertName: string;
}

export interface CreateBookingBody {
  items: { tier: TierId; quantity: number }[];
  simulatePayment: SimulatedPayment;
}
