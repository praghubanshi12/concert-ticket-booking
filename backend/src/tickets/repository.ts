import { TICKET_STATUS } from "../constants/ticket-status.js";
import { TIER_PRICES_CENTS, TIERS, type Tier } from "../constants/tiers.js";
import { pool } from "../db/pool.js";

// The one definition of "can be sold now": free, or held by a booking whose hold has
// lapsed. Anything that counts available tickets must use it too, so a count can never
// disagree with what the claim would take.
// Built from constants rather than parameters because it is spliced into queries with
// different parameter numbering; it contains no request data.
export const AVAILABLE_PREDICATE = `(status = '${TICKET_STATUS.AVAILABLE}' OR (status = '${TICKET_STATUS.HELD}' AND hold_expires_at < now()))`;

export interface AvailableTicket {
  id: number;
  label: string;
}

export interface TierAvailability {
  tier: Tier;
  priceCents: number;
  available: number;
  tickets: AvailableTicket[];
}

// Every tier in fixed order, from one indexed query; a sold-out tier comes back as 0 and
// [] rather than vanishing. Reads take no locks, so browsing never waits on a booking.
// The list is a snapshot: the claim decides, and SKIP LOCKED can still pass over a row
// listed here that another buyer is claiming at that moment.
export async function listAvailability(
  concertId: number,
): Promise<TierAvailability[]> {
  const result = await pool.query<{ tier: Tier; tickets: AvailableTicket[] }>(
    `SELECT tier,
       json_agg(json_build_object('id', id, 'label', label) ORDER BY id) AS tickets
     FROM tickets
     WHERE concert_id = $1 AND ${AVAILABLE_PREDICATE}
     GROUP BY tier`,
    [concertId],
  );
  return TIERS.map((tier) => {
    const tickets = result.rows.find((row) => row.tier === tier)?.tickets ?? [];
    return {
      tier,
      priceCents: TIER_PRICES_CENTS[tier],
      available: tickets.length,
      tickets,
    };
  });
}
