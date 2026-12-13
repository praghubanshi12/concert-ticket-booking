// Client-side tunables. The server enforces its own limits; these only shape the UI.

// Availability is re-read every POLL_INTERVAL_MS ± POLL_JITTER_MS while the tab is visible.
// The jitter keeps tabs opened together from polling together.
export const POLL_INTERVAL_MS = 10_000;
export const POLL_JITTER_MS = 1_000;

// A hint for the stepper only; the server's MAX_QUANTITY_PER_TIER decides.
export const MAX_QUANTITY_PER_TIER = 10;

// Backoff for 409 BOOKING_IN_PROGRESS: starts at Retry-After, doubles up to the ceiling,
// plus jitter. Gives up after the server's 2-minute hold plus a margin.
// DEFAULT_RETRY_AFTER_SECONDS stands in when the 409 has no usable Retry-After header.
export const DEFAULT_RETRY_AFTER_SECONDS = 1;
export const IN_PROGRESS_MAX_DELAY_MS = 8_000;
export const IN_PROGRESS_JITTER_MS = 500;
export const MAX_IN_PROGRESS_WAIT_MS = 150_000;

// Users are mocked (no auth, per the assignment); the id goes in the X-User-Id header.
export const MOCK_USERS = ["alice", "bob", "carol"] as const;
