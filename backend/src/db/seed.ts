import type pg from "pg";
import { TIER, TIERS, type Tier } from "../constants/tiers.js";

const TIER_STOCK: Readonly<Record<Tier, number>> = Object.freeze({
  [TIER.VIP]: 50,
  [TIER.FRONT_ROW]: 100,
  [TIER.GA]: 300,
});

interface SeedConcert {
  name: string;
  venue: string;
  timeZone: string;
  daysFromToday: number;
  localStartTime: string;
}

// Two venues in different zones, so the UI's venue time and local time visibly differ.
const DEFAULT_CONCERTS: readonly SeedConcert[] = [
  {
    name: "Midnight Echoes Live",
    venue: "O2 Academy Brixton, London",
    timeZone: "Europe/London",
    daysFromToday: 30,
    localStartTime: "19:30",
  },
  {
    name: "Neon Harbor Tour",
    venue: "Madison Square Garden, New York",
    timeZone: "America/New_York",
    daysFromToday: 45,
    localStartTime: "20:00",
  },
];

export async function seedDefaultConcerts(
  client: pg.ClientBase,
): Promise<void> {
  for (const concert of DEFAULT_CONCERTS) {
    await seedConcertIfMissing(client, concert);
  }
}

async function seedConcertIfMissing(
  client: pg.ClientBase,
  concert: SeedConcert,
): Promise<void> {
  const existing = await client.query(
    "SELECT 1 FROM concerts WHERE name = $1",
    [concert.name],
  );
  if (existing.rowCount !== 0) return;

  // Start time is the local wall-clock time at the venue, stored as UTC.
  const inserted = await client.query<{ id: number }>(
    `INSERT INTO concerts (name, venue, starts_at, time_zone)
     VALUES ($1, $2,
       (date_trunc('day', now() AT TIME ZONE $3::text) + make_interval(days => $4::int) + $5::time) AT TIME ZONE $3::text,
       $3::text)
     RETURNING id`,
    [
      concert.name,
      concert.venue,
      concert.timeZone,
      concert.daysFromToday,
      concert.localStartTime,
    ],
  );
  const concertId = inserted.rows[0]!.id;

  for (const tier of TIERS) {
    await insertTickets(client, concertId, tier, TIER_STOCK[tier]);
  }
}

// One row per ticket, labelled VIP-001, VIP-002, ... within the concert.
export async function insertTickets(
  client: pg.ClientBase | pg.Pool,
  concertId: number,
  tier: Tier,
  count: number,
): Promise<void> {
  await client.query(
    `INSERT INTO tickets (concert_id, tier, label)
     SELECT $1, $2::text, $2::text || '-' || lpad(n::text, 3, '0')
     FROM generate_series(1, $3::int) AS n`,
    [concertId, tier, count],
  );
}
