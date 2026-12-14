import pg from "pg";
import { config } from "../config.js";

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: config.dbPoolMax,
  // A stuck query or a stalled handler cannot hold ticket row locks for longer than these.
  statement_timeout: config.dbStatementTimeoutMs,
  idle_in_transaction_session_timeout: config.dbIdleInTxTimeoutMs,
  connectionTimeoutMillis: config.dbConnectTimeoutMs,
});

pool.on("error", (err) => {
  console.error("Idle database client error:", err.message);
});

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {
      // The connection is broken: report the original error, and destroy the client below
      // so the pool never hands it to another request.
      broken = true;
    });
    throw err;
  } finally {
    client.release(broken);
  }
}
