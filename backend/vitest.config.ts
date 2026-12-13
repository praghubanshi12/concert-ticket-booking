import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      // An instant payment keeps every request's claim and settle close together.
      PAYMENT_SIMULATED_LATENCY_MS: "0",
    },
  },
});
