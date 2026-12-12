import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Resolved from this file, not process.cwd(): `npm run dev -w backend` runs inside backend/.
const rootEnvFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  // Variables already set in the environment win, so tests can point DATABASE_URL at concert_booking_test.
  process.loadEnvFile(rootEnvFile);
}

const positiveInt = z.coerce.number().int().positive();

const envSchema = z.object({
  PORT: positiveInt.default(3000),
  // Same names and defaults as docker-compose.yml, so one .env drives both.
  POSTGRES_USER: z.string().min(1).default("admin"),
  POSTGRES_PASSWORD: z.string().min(1).default("admin!123!"),
  POSTGRES_DB: z.string().min(1).default("concert_booking"),
  POSTGRES_HOST: z.string().min(1).default("localhost"),
  POSTGRES_PORT: positiveInt.default(5432),
  // Overrides the URL built from POSTGRES_*; tests set it to point at concert_booking_test.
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

// process.loadEnvFile does not expand ${VAR}, so the URL is assembled here instead of in .env.
function buildDatabaseUrl(env: z.infer<typeof envSchema>): string {
  const user = encodeURIComponent(env.POSTGRES_USER);
  const password = encodeURIComponent(env.POSTGRES_PASSWORD);
  const db = encodeURIComponent(env.POSTGRES_DB);
  return `postgres://${user}:${password}@${env.POSTGRES_HOST}:${env.POSTGRES_PORT}/${db}`;
}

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
    databaseUrl: env.DATABASE_URL ?? buildDatabaseUrl(env),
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
