// Shared by vitest.config.ts and globalSetup. Only TEST_DATABASE_URL is read, never .env
// or DATABASE_URL, so the tests cannot touch the app's database by accident.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://admin:admin!123!@localhost:5432/concert_booking_test";
