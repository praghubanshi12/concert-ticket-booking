import { pool } from "../db/pool.js";

export interface ConcertView {
  id: number;
  name: string;
  venue: string;
  // UTC ISO 8601; the client renders it in the buyer's zone and in the venue's.
  startsAt: string;
  // IANA zone of the venue, e.g. "Europe/London".
  timeZone: string;
}

export async function concertExists(concertId: number): Promise<boolean> {
  const result = await pool.query("SELECT 1 FROM concerts WHERE id = $1", [
    concertId,
  ]);
  return result.rowCount !== 0;
}

// Soonest first; id breaks ties so the order is stable between polls.
export async function listConcerts(): Promise<ConcertView[]> {
  const result = await pool.query<{
    id: number;
    name: string;
    venue: string;
    starts_at: Date;
    time_zone: string;
  }>(
    `SELECT id, name, venue, starts_at, time_zone FROM concerts
     ORDER BY starts_at, id`,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    venue: row.venue,
    startsAt: row.starts_at.toISOString(),
    timeZone: row.time_zone,
  }));
}
