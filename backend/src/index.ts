import { createApp } from "./app.js";
import { logger } from "./logger.js";
import { config } from "./config.js";
import { pool } from "./db/pool.js";

// Long enough for in-flight bookings to settle; short enough that a stuck one cannot stall a deploy.
const SHUTDOWN_TIMEOUT_MS = 10_000;

// Express 5 passes a listen failure (such as a port already in use) to this callback.
const server = createApp().listen(config.port, (err) => {
  if (err) {
    logger.fatal({ err, port: config.port }, "api failed to start");
    process.exit(1);
  }
  logger.info({ port: config.port }, "api listening");
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down: no new connections");

  setTimeout(() => {
    logger.error("shutdown timed out, forcing exit");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  // Requests already in flight finish first, so a rolling deploy never cuts a booking mid-claim.
  server.close(async (err) => {
    if (err) logger.error({ err }, "server close failed");
    await pool.end();
    logger.info("database pool closed, exiting");
    process.exit(err ? 1 : 0);
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
