# Concert Ticket Booking

[![CI](https://github.com/praghubanshi12/concert-ticket-booking/actions/workflows/ci.yml/badge.svg)](https://github.com/praghubanshi12/concert-ticket-booking/actions/workflows/ci.yml)

A concert ticket booking app with three tiers: VIP ($100), Front Row ($50) and General Admission ($10). React + TypeScript frontend, Node + TypeScript API, Postgres. The focus is that no ticket is ever sold twice, however many buyers race for it.

Users are mocked, payment is simulated and prices are in USD.

**Try it on staging:** https://concert.pranayaraghubanshi.com (API: https://apiconcert.pranayaraghubanshi.com). See [Staging](#staging) for all links.

![Booking page](assets/screenshot.png)

## Contents

1. [Staging](#staging)
2. [Running locally](#running-locally)
3. [Using the app](#using-the-app)
4. [Tests](#tests)
5. [How double-booking is prevented](#how-double-booking-is-prevented)
6. [Decisions and trade-offs](#decisions-and-trade-offs)
7. [Availability (99.99%)](#availability-9999)
8. [Scale (1M DAU, 50k concurrent)](#scale-1m-dau-50k-concurrent)
9. [Performance (p95 < 500 ms)](#performance-p95--500-ms)
10. [Global users](#global-users)
11. [API reference](#api-reference)
12. [Assumptions, limitations and next steps](#assumptions-limitations-and-next-steps)

## Staging

| What                | URL                                                              |
| ------------------- | ---------------------------------------------------------------- |
| Web app             | **https://concert.pranayaraghubanshi.com**                       |
| API                 | https://apiconcert.pranayaraghubanshi.com                        |
| Health check        | https://apiconcert.pranayaraghubanshi.com/health                 |
| Concerts            | https://apiconcert.pranayaraghubanshi.com/api/concerts           |
| Tickets (concert 1) | https://apiconcert.pranayaraghubanshi.com/api/concerts/1/tickets |
| Source              | https://github.com/praghubanshi12/concert-ticket-booking         |
| CI / deploys        | https://github.com/praghubanshi12/concert-ticket-booking/actions |

Staging is deployed from `dev` after CI passes, on a single VPS behind Traefik. The web app also proxies the API at `/api`. The database is shared with other reviewers, so a tier may already be sold out.

To book against staging from a terminal:

```bash
curl -X POST https://apiconcert.pranayaraghubanshi.com/api/concerts/1/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: alice' \
  -H "Idempotency-Key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d '{"items":[{"tier":"GA","quantity":1}]}'

curl -H 'X-User-Id: alice' https://apiconcert.pranayaraghubanshi.com/api/bookings
```

## Running locally

Requires Docker with Compose v2, and Node 22 (`.nvmrc`) for dev mode and tests.

**1. Start Postgres 16.** The app connects to an external Postgres rather than starting its own. If you do not have one:

```bash
docker run -d --name concert-booking-db \
  -e POSTGRES_USER=admin -e POSTGRES_PASSWORD='admin!123!' -e POSTGRES_DB=concert_booking \
  -p 5432:5432 postgres:16
```

On an existing server, create an empty database first; setup creates tables only.

**2. Configure.** The defaults match the container above.

```bash
cp .env.example .env
```

**3a. Run with Docker Compose** at http://localhost:8080. The containers reach the host's database through `host.docker.internal`:

```bash
POSTGRES_HOST=host.docker.internal docker compose up --build            # bash / zsh
$env:POSTGRES_HOST="host.docker.internal"; docker compose up --build    # PowerShell
```

A one-off `setup` container applies the schema and seed, then the API starts, then nginx serves the UI and proxies `/api`. Overriding `POSTGRES_HOST` in the shell keeps `.env` valid for dev mode; in PowerShell, run `Remove-Item Env:POSTGRES_HOST` before switching.

**3b. Or run in dev mode** (UI on http://localhost:5173, API on :3000):

```bash
npm install
npm run db:setup    # idempotent; db:reset to start over
npm run dev
```

**Troubleshooting**

- Port 5432 taken (e.g. by Postgres in WSL): use `-p 5433:5432` and `POSTGRES_PORT=5433`.
- Linux with a host-installed Postgres: Compose maps `host.docker.internal` via `host-gateway` (Docker 20.10+), but Postgres must also accept connections from the Docker bridge (`listen_addresses`, `pg_hba.conf`). Only tested on Docker Desktop; the `docker run` database above avoids this.
- Open the UI via `localhost` or HTTPS: idempotency keys use `crypto.randomUUID()`, which browsers only expose in secure contexts.

## Using the app

Pick a concert and a mock user (alice, bob, carol), choose quantities, **Continue to payment**, then **Simulate successful payment** or **Simulate failed payment**. A failed payment releases the tickets. The current user's bookings are listed under **My bookings**. Availability polls every ~10 s.

Via the API (port 3000 in dev mode; use Git Bash on Windows):

```bash
curl -X POST localhost:8080/api/concerts/1/bookings \
  -H 'Content-Type: application/json' -H 'X-User-Id: alice' \
  -H "Idempotency-Key: $(node -e 'console.log(crypto.randomUUID())')" \
  -d '{"items":[{"tier":"VIP","quantity":2}],"simulatePayment":"failure"}'
```

## Tests

```bash
docker exec concert-booking-db createdb -U admin concert_booking_test
npm test
```

The tests use `TEST_DATABASE_URL` (default `postgres://admin:admin!123!@localhost:5432/concert_booking_test`), never `.env`. They drop and recreate tables, so they refuse any database that is not on `localhost` or whose name does not end in `_test`.

CI runs lint, format check, typecheck, tests (against a throwaway Postgres 16 service container) and both builds on every push and PR.

## How double-booking is prevented

Two buyers press Pay for the last ticket at once; both read "1 available" and both write. The requests may hit different API instances, so the database has to arbitrate.

### Races handled

| Race                                                           | Safeguard                                          | Code                                                                          | Test                          |
| -------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------- |
| Many buyers claim the same tier at once                        | Row locks with `FOR UPDATE SKIP LOCKED`            | `claimTickets` in [repository.ts](backend/src/bookings/repository.ts)         | Last ticket; mixed quantities |
| One tier in a multi-tier order runs out                        | The whole claim transaction rolls back             | `createBooking` in [service.ts](backend/src/bookings/service.ts)              | All or nothing across tiers   |
| The same request arrives twice (double click, retry)           | `UNIQUE (user_id, idempotency_key)`                | `insertPendingBooking` in [repository.ts](backend/src/bookings/repository.ts) | Same request at once          |
| A payment result and a retry settle the same booking           | The booking row is locked before its tickets       | `lockBookingStatus` in [repository.ts](backend/src/bookings/repository.ts)    | Not automated                 |
| A hold lapses during a slow payment and the tickets are resold | Settle confirms only if every ticket is still held | `lockHeldTicketCount` in [repository.ts](backend/src/bookings/repository.ts)  | Checked by hand               |

Each safeguard has a comment at that spot in the code explaining the race it prevents.

### How it works

**One row per ticket.** Each ticket has a single `booking_id`, so two owners cannot be represented. Check constraints tie `status` to `booking_id` and `hold_expires_at` ([schema.sql](backend/src/db/schema.sql)).

**Claim with `SKIP LOCKED`** (`claimTickets` in [repository.ts](backend/src/bookings/repository.ts)), one statement per tier:

```sql
WITH picked AS (
  SELECT id FROM tickets
  WHERE concert_id = $4 AND tier = $1
    AND (status = 'available' OR (status = 'held' AND hold_expires_at < now()))
  ORDER BY id
  LIMIT $2
  FOR UPDATE SKIP LOCKED
)
UPDATE tickets t
SET status = 'held', booking_id = $3, hold_expires_at = now() + make_interval(mins => $5)
FROM picked WHERE t.id = picked.id
RETURNING t.id, t.tier, t.label;
```

Concurrent buyers lock different rows and never wait on each other. Postgres re-evaluates the `WHERE` after locking, so `READ COMMITTED` is sufficient.

**Hold → pay → settle** ([service.ts](backend/src/bookings/service.ts)):

1. **Claim** (transaction 1): insert a `pending` booking and claim each tier. Any shortfall rolls back everything → `409 INSUFFICIENT_TICKETS`. No partial orders.
2. **Pay** with no transaction or connection held. The hold (2 min default) reserves the tickets.
3. **Settle** (transaction 2): lock the booking so a concurrent settle has to wait its turn, then lock its tickets. The order is always the same, so two settles cannot deadlock.
   - Paid, all still held → `confirmed`, `201`.
   - Payment failed → release, `402 PAYMENT_FAILED`.
   - Paid but the hold lapsed and tickets were taken → release the rest, `expired`, simulated refund, `409 HOLD_EXPIRED`.

A crash mid-payment needs no cleanup: expired holds are reclaimed by the next claim. No cron job.

**Idempotency.** `UNIQUE (user_id, idempotency_key)` maps retries and double clicks to one booking. A finished booking replays its response; an in-flight one returns `409 BOOKING_IN_PROGRESS` with `Retry-After`; the same key with a different (normalised) body returns `422 IDEMPOTENCY_KEY_REUSED`. On the client, only [useCreateBooking.ts](frontend/src/hooks/useCreateBooking.ts) creates or discards keys; a key is kept only while the outcome is unknown.

### Evidence

[bookings.test.ts](backend/test/bookings.test.ts): seven tests through the HTTP stack (Supertest) against real Postgres 16, nothing mocked. Four are races:

| Race test                   | Setup                                     | Must hold                                                                |
| --------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| Last ticket                 | 50 buyers, 1 VIP                          | One `201`; 49 `409 INSUFFICIENT_TICKETS`                                 |
| Mixed quantities            | 50 buyers × 1–5 GA, 30 in stock           | Each gets exactly what was asked or `INSUFFICIENT_TICKETS`; ≤ 30 sold    |
| All or nothing across tiers | 50 buyers × (2 VIP + 1 GA), 1 GA in stock | One winner; losers' VIP holds rolled back, 98 VIP remain                 |
| Same request at once        | 10 copies, same user and key              | One booking of 2 tickets; each copy gets it or `409 BOOKING_IN_PROGRESS` |

After each race, a database check asserts that no ticket has two bookings, booked rows match the `201` responses exactly, nothing is left `held`, and losing bookings were rolled back. The other three tests cover payment failure, key reuse with a different body, and an out-of-range quantity.

Each race test fails when its safeguard is removed (2026-12-14, three runs each): without `SKIP LOCKED`, last-ticket and mixed-quantity fail; without the rollback, cross-tier fails; without the unique key, the ten copies bought every ticket. The last-ticket test without `SKIP LOCKED` failed 20/20 runs on 2026-12-12 and 5/5 on 2026-12-14. In the 2026-12-12 runs there was still exactly one `201`, but 19 of the 49 losers got `HOLD_EXPIRED` instead of `INSUFFICIENT_TICKETS`, which is why the test asserts error codes and not just statuses.

Manual checks against Postgres 16 (2026-12-13): 60 concurrent GA bookings requesting ~400 of 300 tickets sold exactly 300 (45 succeeded, 15 got `409`); with every VIP row locked by another transaction for 20 s, a booking returned `409` in 18 ms instead of blocking.

### Known limitations

- `SKIP LOCKED` can report a momentary false "sold out" while another claim is about to roll back. It never oversells.
- The payment result is held in memory between pay and settle, so a crash there loses the record of a successful charge. The guarantee is "never two owners", not "never charged without tickets". See [Availability](#availability-9999).
- Tickets are held at Pay, so the first to pay wins, not the first to open checkout (see below).

## Decisions and trade-offs

| Decision                                           | Alternative                               | Why                                                                                                                | Cost                                                                                                |
| -------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| One row per ticket                                 | Per-tier counter                          | Tickets need an identity to be listed and owned; the schema rules out two owners                                   | More rows (450 per concert; fine for Postgres even at stadium size)                                 |
| `FOR UPDATE SKIP LOCKED`                           | Plain `FOR UPDATE`; optimistic versioning | Parallel claims with no queueing, retry storms or deadlocks                                                        | Momentary false "sold out"                                                                          |
| Postgres row locks                                 | Redis / in-process locks                  | Correct across any number of API instances, no extra infrastructure                                                | Contention lands on the database                                                                    |
| Pay outside the transaction                        | Charge inside one transaction             | Locks last milliseconds, not provider latency                                                                      | Two transactions, plus the crash gap above                                                          |
| Hold at Pay (first to pay wins)                    | Hold at checkout with a countdown         | With simulated payment an early hold protects nothing and needs cancel endpoints, cleanup and anti-hoarding limits | A buyer can reach checkout and still lose the ticket. With real card entry I would hold at checkout |
| Idempotency key on the bookings table              | Separate idempotency store                | One insert reserves the key and creates the booking                                                                | Keys never expire                                                                                   |
| Plain SQL with `pg`                                | ORM                                       | Locking clauses are visible as they run                                                                            | Hand-written row mapping                                                                            |
| Idempotent `schema.sql` as a separate setup step   | Migration tool; DDL at API start          | Replicas never race on DDL                                                                                         | The first schema change needs real migrations                                                       |
| Concerts as data (two seeded, London and New York) | One hard-coded event                      | A `concert_id` is cheap now and a migration later                                                                  | No admin flow                                                                                       |
| Mock users via `X-User-Id`                         | Login                                     | Auth is out of scope                                                                                               | Anyone can read anyone's bookings                                                                   |
| Polling every 10 ± 1 s while visible               | WebSockets / SSE                          | Stateless and CDN-cacheable; the claim is authoritative anyway                                                     | Counts up to ~10 s stale                                                                            |
| Plain React state, hooks with `AbortController`    | React Query, Redux                        | A single page does not need more                                                                                   | Revisit as screens grow                                                                             |
| Switchers locked while a booking is in flight      | Persist pending keys per user and concert | Aborting does not cancel server-side, so switching mid-booking could buy twice                                     | After an unknown outcome the switchers unlock, so a double buy is still possible                    |
| Buyer must accept a reduced order                  | Silently pay for what is left             | No one pays for a quantity they did not choose                                                                     | One extra click                                                                                     |
| Hand-written frontend API types                    | Shared package / OpenAPI codegen          | Five small types; a third workspace adds build, Docker and CI wiring                                               | Drift is caught only by hand                                                                        |
| Tests against real Postgres                        | In-memory fake                            | Exercises the real row lock and fails without it                                                                   | Needs a local `*_test` database                                                                     |
| External Postgres                                  | Postgres container in Compose             | The staging VPS already runs Postgres; the app uses a database it does not own, as in production                   | One extra local command                                                                             |
| Staging deploy over SSH, built on the server       | Build in CI, push to a registry           | No registry; only the SSH key leaves GitHub                                                                        | Builds use server CPU; no image to roll back to                                                     |
| nginx serves the UI and proxies `/api`             | API exposed with CORS                     | Same origin in dev and Compose; one published port                                                                 | One more container                                                                                  |

## Availability (99.99%)

_Sections on availability, scale, performance and global users are design intent, not built, unless marked._

99.99% is ~52 min/year (4.3 min/month), so failover must be automatic.

- **API:** stateless, three AZs behind a load balancer. Already built: `/health` checks the database, and `SIGTERM` drains in-flight requests for rolling deploys.
- **Database:** synchronous standby in another AZ with automatic failover (RPO 0, ~1 min failover target), plus WAL archiving for point-in-time recovery.
- **Releases:** backward-compatible migrations run as a step before rollout (setup is already separate from API start).
- **Primary down:** browsing is served from cache and booking returns `503`. Consistency over availability for inventory.
- **Timeouts:** statement, idle-in-transaction and connect timeouts are set on the pool; a real provider would also need a timeout and a circuit breaker.
- **Payment gap:** persist a payment intent before charging, use the booking id as the provider's idempotency key, and reconcile `pending` bookings against provider status.

## Scale (1M DAU, 50k concurrent)

_Assumed numbers, not measurements._

- **Reads:** 50k pages polling every 10 s ≈ 5,000 req/s. A 1 s CDN cache cuts origin load to roughly (edge locations × concerts) req/s.
- **Payload:** `GET /tickets` returns every available ticket: ~13 kB for 450 tickets, ~1.6 MB (250 kB gzipped) for a 50k-seat venue. Next: poll counts only and paginate the list on demand.
- **Writes are the bottleneck:** an on-sale hits one concert's rows, and more API instances do not help. 50k buyers in the first minute ≈ 830 bookings/s. Beyond one primary: a waiting room that admits buyers at the rate the database sustains, PgBouncer, and partitioning by concert.
- **Abuse (not built):** rate limits in a shared store such as Redis, WAF and bot detection, per-account limits once auth exists. Not needed for correctness, only to stop one client buying everything.

## Performance (p95 < 500 ms)

_Not load-tested; p95 is a target._

| Step                                                          | Budget                                 |
| ------------------------------------------------------------- | -------------------------------------- |
| Network to the concert's home region (warm TLS)               | 50–150 ms                              |
| Validation and routing                                        | < 5 ms                                 |
| Claim transaction (index on `(concert_id, tier, status, id)`) | 10–30 ms                               |
| Payment                                                       | 0 ms simulated; a real provider varies |
| Settle transaction                                            | 10–30 ms                               |
| **Total without a real provider**                             | **~75–215 ms**                         |

Locally a single booking takes ~20 ms over `localhost` (not a benchmark). If a real provider exceeds the budget, return `202` once the tickets are held and confirm asynchronously.

## Global users

- **Built:** UTC storage and ISO 8601 on the wire; each concert has an IANA time zone, shown alongside the viewer's local time. Prices are formatted with `Intl.NumberFormat` and labelled USD.
- CDN for the UI and cached availability.
- One home region per concert owns its inventory, so each ticket has a single writer. Multi-region writes would need consensus on every booking for no benefit.

## API reference

Port 8080 (Compose), 3000 (dev), or the [staging URLs](#staging). Times are UTC ISO 8601; money is integer US cents, priced by the server.

| Endpoint                                 | Headers                        | Success                                                                             |
| ---------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------- |
| `GET /api/concerts`                      |                                | `200` `{ concerts: [{ id, name, venue, startsAt, timeZone }] }`, soonest first      |
| `GET /api/concerts/:concertId/tickets`   |                                | `200` `{ tiers: [{ tier, priceCents, available, tickets: [{ id, label }] }] }`      |
| `POST /api/concerts/:concertId/bookings` | `X-User-Id`, `Idempotency-Key` | `201` confirmed booking; the same key and body replays the same response            |
| `GET /api/bookings`                      | `X-User-Id`                    | `200` `{ bookings: [...] }`, newest first, each with `concertName`                  |
| `GET /health`                            |                                | `200` `{ status: "ok" }`; `503` `{ status: "unavailable" }` if the database is down |

`X-User-Id`: 1–64 of `[A-Za-z0-9_-]`. `Idempotency-Key`: 8–128 of the same.

Request and `201` response:

```json
{
  "items": [
    { "tier": "VIP", "quantity": 2 },
    { "tier": "GA", "quantity": 1 }
  ],
  "simulatePayment": "success"
}
```

```json
{
  "id": "…uuid…",
  "concertId": 1,
  "status": "confirmed",
  "totalCents": 21000,
  "createdAt": "2026-12-13T10:00:00.000Z",
  "tickets": [
    { "id": 1, "tier": "VIP", "label": "VIP-001" },
    { "id": 2, "tier": "VIP", "label": "VIP-002" },
    { "id": 151, "tier": "GA", "label": "GA-001" }
  ]
}
```

Tiers: `VIP`, `FRONT_ROW`, `GA`. Quantity 1–10, each tier at most once; unknown fields (such as a price) are rejected. `simulatePayment`: `"success"` (default) or `"failure"`.

Errors are `{ "error": { "code", "message" } }`:

| Status | Code                             | When                                                  |
| ------ | -------------------------------- | ----------------------------------------------------- |
| `400`  | `VALIDATION_ERROR`               | Bad body, header or id (`413` for a body over 100 kB) |
| `402`  | `PAYMENT_FAILED`                 | Simulated payment failed; tickets released            |
| `404`  | `CONCERT_NOT_FOUND`, `NOT_FOUND` | Unknown concert or route                              |
| `409`  | `INSUFFICIENT_TICKETS`           | Not enough tickets in a tier; nothing booked          |
| `409`  | `HOLD_EXPIRED`                   | Hold lapsed during payment and the tickets were taken |
| `409`  | `BOOKING_IN_PROGRESS`            | Same key still processing; see `Retry-After`          |
| `422`  | `IDEMPOTENCY_KEY_REUSED`         | Same key, different body                              |
| `500`  | `INTERNAL_ERROR`                 | Unexpected; details logged, not returned              |

## Assumptions, limitations and next steps

**Assumptions:** mocked users, simulated payment, USD only.

**Shortcuts taken for time:**

- Concerts are seeded, with no admin flow. Tier prices are the same for every concert (next: a `concert_tiers` table).
- Polling instead of push, with the full ticket list on every poll.
- No load test.
- No frontend tests. Not covered by automated tests: a lapsed hold resold during a slow payment and cross-concert isolation (both checked by hand), and a retry racing the original settle.
- `schema.sql` instead of migration tooling.
- Staging only; no production environment or image registry (next: publish images, deploy on tags, promote to production).
- No rate limiting, and the payment outcome is not persisted.
- The web container runs stock `nginx:alpine` (root master process); the API runs as the non-root `node` user.
- Idempotency keys never expire.
