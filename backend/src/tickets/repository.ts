import { TICKET_STATUS } from "../constants/ticket-status.js";
import { TIER_PRICES_CENTS, TIERS, type Tier } from "../constants/tiers.js";
import { pool } from "../db/pool.js";

// The single definition of "available": free, or held with a lapsed hold. Counts use it
// too, so they always agree with what a claim would take. Built from constants only, with
// no request data, so it is safe to splice into queries.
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

// Every tier in fixed order; a sold-out tier returns 0 and an empty list. Reads take no
// locks, so browsing never waits on a booking. This is a snapshot; the claim has the
// final say.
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
