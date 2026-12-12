import pg from "pg";
import { applySchema, dropSchema } from "../src/db/schema.js";
import { TEST_DATABASE_URL } from "./testDatabaseUrl.js";

const TEST_DATABASE_SUFFIX = "_test";

// Runs once before any test file. Uses its own client and never imports the app config,
// which would parse the main process's environment instead of the test one.
export async function setup(): Promise<void> {
  const databaseName = new URL(TEST_DATABASE_URL).pathname.slice(1);
  // The suite truncates every table, so it must never touch a real database.
  if (!databaseName.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Refusing to run tests against "${databaseName}": the database name must end in "${TEST_DATABASE_SUFFIX}".`,
    );
  }

  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    // Recreated on every run so a local database always matches the current schema.sql,
    // exactly as CI's empty database does.
    await dropSchema(client);
    await applySchema(client);
  } finally {
    await client.end();
  }
}
