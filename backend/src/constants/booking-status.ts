// The only place these strings are spelled in TypeScript. The CHECK constraint on
// bookings.status in db/schema.sql must list the same values.
export const BOOKING_STATUS = Object.freeze({
  PENDING: "pending",
  CONFIRMED: "confirmed",
  PAYMENT_FAILED: "payment_failed",
  EXPIRED: "expired",
} as const);
export type BookingStatus =
  (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];
export const BOOKING_STATUSES: readonly BookingStatus[] = Object.freeze(
  Object.values(BOOKING_STATUS),
);
