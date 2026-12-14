import pg from "pg";
import { applySchema, dropSchema } from "../src/db/schema.js";
import { TEST_DATABASE_URL } from "./testDatabaseUrl.js";

const TEST_DATABASE_SUFFIX = "_test";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The suite drops every table, so it only runs against a local database whose name ends
// in _test.
function assertSafeTestDatabase(url: URL): void {
  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!databaseName.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Refusing to run tests against "${databaseName}": the database name must end in "${TEST_DATABASE_SUFFIX}".`,
    );
  }
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(
      `Refusing to run tests against host "${url.hostname}": use a Postgres on localhost.`,
    );
  }
}

// Runs once before all test files. It does not import the app config, which would read
// the main process's environment.
export async function setup(): Promise<void> {
  assertSafeTestDatabase(new URL(TEST_DATABASE_URL));

  const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    // Recreated on every run so the tables always match schema.sql.
    await dropSchema(client);
    await applySchema(client);
  } finally {
    await client.end();
  }
}
