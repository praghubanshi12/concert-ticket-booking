-- Tier and status values below mirror the files in backend/src/constants/.

CREATE TABLE IF NOT EXISTS concerts (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  venue      text NOT NULL,
  starts_at  timestamptz NOT NULL,
  time_zone  text NOT NULL            -- IANA name, e.g. 'Europe/London', for showing venue time
);

CREATE TABLE IF NOT EXISTS bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  concert_id      integer NOT NULL REFERENCES concerts(id),
  user_id         text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash    text NOT NULL,
  status          text NOT NULL CHECK (status IN ('pending','confirmed','payment_failed','expired')),
  total_cents     integer NOT NULL CHECK (total_cents > 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

-- One row per sellable ticket: a single booking_id column means a ticket
-- cannot have two owners.
CREATE TABLE IF NOT EXISTS tickets (
  id              serial PRIMARY KEY,
  concert_id      integer NOT NULL REFERENCES concerts(id),
  tier            text NOT NULL CHECK (tier IN ('VIP','FRONT_ROW','GA')),
  label           text NOT NULL,                     -- 'VIP-001', unique within its concert
  status          text NOT NULL DEFAULT 'available' CHECK (status IN ('available','held','booked')),
  booking_id      uuid REFERENCES bookings(id),
  hold_expires_at timestamptz,
  CHECK ((status = 'available') = (booking_id IS NULL)),
  CHECK ((status = 'held') = (hold_expires_at IS NOT NULL)),
  UNIQUE (concert_id, label)
);
-- The claim is an index range scan per (concert, tier), however many concerts exist.
CREATE INDEX IF NOT EXISTS tickets_claim_idx ON tickets (concert_id, tier, status, id);
CREATE INDEX IF NOT EXISTS tickets_booking_idx ON tickets (booking_id);
