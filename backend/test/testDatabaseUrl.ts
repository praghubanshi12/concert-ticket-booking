// The single source of the test database URL. vitest.config.ts passes it to the test
// workers, and globalSetup imports it directly because it runs in Vitest's main process.
export const TEST_DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgres://admin:admin!123!@localhost:5432/concert_booking_test";
