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
