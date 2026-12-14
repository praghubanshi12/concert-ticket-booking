// Client-side tunables. The server enforces its own limits; these only shape the UI.

// Availability is polled every POLL_INTERVAL_MS ± POLL_JITTER_MS while the tab is visible.
export const POLL_INTERVAL_MS = 10_000;
export const POLL_JITTER_MS = 1_000;

// A hint for the stepper only; the server's MAX_QUANTITY_PER_TIER decides.
export const MAX_QUANTITY_PER_TIER = 10;

// Backoff for 409 BOOKING_IN_PROGRESS. Gives up a little after the server's 2-minute hold.
// DEFAULT_RETRY_AFTER_SECONDS is used when the response has no usable Retry-After.
export const DEFAULT_RETRY_AFTER_SECONDS = 1;
export const IN_PROGRESS_MAX_DELAY_MS = 8_000;
export const IN_PROGRESS_JITTER_MS = 500;
export const MAX_IN_PROGRESS_WAIT_MS = 150_000;

// Mock users, sent in the X-User-Id header.
export const MOCK_USERS = ["alice", "bob", "carol"] as const;
