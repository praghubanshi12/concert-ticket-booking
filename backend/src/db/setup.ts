// Kept apart from API start-up so several API replicas never race to change the schema.
import { pool, withTransaction } from "./pool.js";
import { applySchema } from "./schema.js";
import { seedDefaultConcerts } from "./seed.js";
import type { Tier } from "../constants/tiers.js";

const reset = process.argv.includes("--reset");

// Any fixed number works; it only has to be the same for every setup run.
const SETUP_LOCK_KEY = 7_340_001;

try {
  const counts = await withTransaction(async (client) => {
    // Two setups at once (a compose restart, two terminals) would both find no concert and
    // both seed it. The lock makes the second wait; it then sees the first one's rows and skips.
    await client.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK_KEY]);
    if (reset) {
      // Dropping (not truncating) lets an edited schema.sql reach an existing database,
      // and restarts the ids so concerts are 1 and 2 again.
      await client.query("DROP TABLE IF EXISTS tickets, bookings, concerts");
    }
    await applySchema(client);
    await seedDefaultConcerts(client);
    const result = await client.query<{
      name: string;
      tier: Tier;
      count: number;
    }>(
      `SELECT c.name, t.tier, count(*)::int AS count
       FROM tickets t JOIN concerts c ON c.id = t.concert_id
       GROUP BY c.id, c.name, t.tier ORDER BY c.id, t.tier`,
    );
    return result.rows;
  });
  console.log(reset ? "Database reset." : "Database ready.");
  console.table(counts);
} catch (err) {
  console.error(
    "Database setup failed:",
    err instanceof Error ? err.message : err,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
