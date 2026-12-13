// Kept apart from API start-up so several API replicas never race to change the schema.
//   setup.ts          apply the schema, then seed (the default; docker compose runs this)
//   setup.ts schema   apply the schema only
//   setup.ts seed     seed only; the schema must already exist
//   setup.ts reset    drop every table, then apply the schema and seed
import type pg from "pg";
import { pool, withTransaction } from "./pool.js";
import { applySchema, dropSchema } from "./schema.js";
import { seedDefaultConcerts } from "./seed.js";
import type { Tier } from "../constants/tiers.js";

const COMMANDS = ["setup", "schema", "seed", "reset"] as const;
type Command = (typeof COMMANDS)[number];

function parseCommand(arg: string | undefined): Command {
  if (arg === undefined) return "setup";
  const command = COMMANDS.find((c) => c === arg);
  if (!command) {
    console.error(
      `Unknown command "${arg}". Use one of: ${COMMANDS.join(", ")}.`,
    );
    process.exit(1);
  }
  return command;
}

const command = parseCommand(process.argv[2]);

// Any fixed number works; it only has to be the same for every setup run.
const SETUP_LOCK_KEY = 7_340_001;

async function ticketCounts(client: pg.ClientBase) {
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
}

try {
  const counts = await withTransaction(async (client) => {
    // Two setups at once (a compose restart, two terminals) would both find no concert and
    // both seed it. The lock makes the second wait; it then sees the first one's rows and skips.
    await client.query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK_KEY]);
    if (command === "reset") {
      // Restarts the ids too, so concerts are 1 and 2 again.
      await dropSchema(client);
    }
    if (command !== "seed") {
      await applySchema(client);
    }
    if (command !== "schema") {
      await seedDefaultConcerts(client);
    }
    return ticketCounts(client);
  });
  const done: Record<Command, string> = {
    setup: "Database ready.",
    schema: "Schema applied.",
    seed: "Seed applied.",
    reset: "Database reset.",
  };
  console.log(done[command]);
  console.table(counts);
} catch (err) {
  console.error(
    `Database ${command} failed:`,
    err instanceof Error ? err.message : err,
  );
  if (command === "seed") {
    console.error(
      "If the tables do not exist yet, run `npm run db:schema` first.",
    );
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
