import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./test/testDatabaseUrl.js";

export default defineConfig({
  test: {
    // Test files share one database, so they must not run at the same time.
    fileParallelism: false,
    globalSetup: "./test/globalSetup.ts",
    env: {
      // Set here, so it wins over any DATABASE_URL or POSTGRES_* in the root .env.
      DATABASE_URL: TEST_DATABASE_URL,
      // Payment latency widens the window in which a missing lock goes unnoticed.
      PAYMENT_SIMULATED_LATENCY_MS: "0",
      // With fewer connections the 50 buyers queue up and the race test passes without a race.
      DB_POOL_MAX: "20",
    },
  },
});
