import { TICKET_STATUS } from "../constants/ticket-status.js";

// The one definition of "can be sold now": free, or held by a booking whose hold has
// lapsed. Anything that counts available tickets must use it too, so a count can never
// disagree with what the claim would take.
// Built from constants rather than parameters because it is spliced into queries with
// different parameter numbering; it contains no request data.
export const AVAILABLE_PREDICATE = `(status = '${TICKET_STATUS.AVAILABLE}' OR (status = '${TICKET_STATUS.HELD}' AND hold_expires_at < now()))`;
