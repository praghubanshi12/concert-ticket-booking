import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { buildDatabaseUrl } from "./db/databaseUrl.js";

// Resolved from this file, not process.cwd(): `npm run dev -w backend` runs inside backend/.
const rootEnvFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  // Variables already set in the environment win over the file.
  process.loadEnvFile(rootEnvFile);
}

const positiveInt = z.coerce.number().int().positive();

const envSchema = z.object({
  PORT: positiveInt.default(3000),
  // Where the Postgres server is. docker-compose.yml passes the same keys to its containers.
  POSTGRES_USER: z.string().min(1).default("admin"),
  POSTGRES_PASSWORD: z.string().min(1).default("admin!123!"),
  POSTGRES_DB: z.string().min(1).default("concert_booking"),
  POSTGRES_HOST: z.string().min(1).default("localhost"),
  POSTGRES_PORT: positiveInt.default(5432),
  // Overrides the URL built from POSTGRES_*.
  DATABASE_URL: z.string().min(1).optional(),
  DB_POOL_MAX: positiveInt.default(20),
  DB_STATEMENT_TIMEOUT_MS: positiveInt.default(5000),
  DB_IDLE_IN_TX_TIMEOUT_MS: positiveInt.default(10000),
  DB_CONNECT_TIMEOUT_MS: positiveInt.default(3000),
  // Zero would make every hold expire the moment it is taken.
  HOLD_DURATION_MINUTES: positiveInt.default(2),
  MAX_QUANTITY_PER_TIER: positiveInt.default(10),
  PAYMENT_SIMULATED_LATENCY_MS: z.coerce
    .number()
    .int()
    .nonnegative()
    .default(0),
});

function loadConfig() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      console.error(`${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }
  const env = parsed.data;
  return Object.freeze({
    port: env.PORT,
    databaseUrl:
      env.DATABASE_URL ??
      buildDatabaseUrl({
        host: env.POSTGRES_HOST,
        port: env.POSTGRES_PORT,
        user: env.POSTGRES_USER,
        password: env.POSTGRES_PASSWORD,
        database: env.POSTGRES_DB,
      }),
    dbPoolMax: env.DB_POOL_MAX,
    dbStatementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    dbIdleInTxTimeoutMs: env.DB_IDLE_IN_TX_TIMEOUT_MS,
    dbConnectTimeoutMs: env.DB_CONNECT_TIMEOUT_MS,
    holdDurationMinutes: env.HOLD_DURATION_MINUTES,
    maxQuantityPerTier: env.MAX_QUANTITY_PER_TIER,
    paymentSimulatedLatencyMs: env.PAYMENT_SIMULATED_LATENCY_MS,
  });
}

export const config = loadConfig();
export type Config = typeof config;
