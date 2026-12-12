// The only place these strings are spelled in TypeScript. The CHECK constraint on
// tickets.status in db/schema.sql must list the same values.
export const TICKET_STATUS = Object.freeze({
  AVAILABLE: "available",
  HELD: "held",
  BOOKED: "booked",
} as const);
export type TicketStatus = (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS];
export const TICKET_STATUSES: readonly TicketStatus[] = Object.freeze(
  Object.values(TICKET_STATUS),
);
