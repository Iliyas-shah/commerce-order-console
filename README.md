# Commerce Order Console

A browser-based order console for a store operations team: browse a catalogue with
stock levels, build and place orders, then find them and move them through
Placed → Packed → Shipped (or Cancelled). Built for the Fynd SDE 1 challenge.
All data is synthetic.

## What it guarantees

- An order with any unavailable item is rejected as a whole; stock and orders are unchanged.
- Stock is deducted on placement and restored **exactly once** on cancellation.
- Cancel is allowed only from Placed or Packed. Skipped or repeated transitions are
  rejected by the **server** (HTTP 409), whatever the UI shows.
- Orders and stock survive a restart (SQLite file on disk).

## Prerequisites

- Node.js 24 (see `.nvmrc`; Node 20.6 or newer is the minimum) and npm
- Git
- If `better-sqlite3` fails to install, install your OS build tools, or use Docker (see below)

## Run it

```bash
git clone [REPO URL]
cd commerce-order-console
npm ci
npm --prefix web ci
npm run build
npm start
```

Open http://localhost:3000. The first start creates `data/orders.db` and seeds six
products (one out of stock). To reset the demo data at any time:

```bash
npm run seed
```

Environment variables: `PORT` (default 3000) and `DB_PATH` (default `data/orders.db`).

### Run with Docker (fallback)

If `better-sqlite3` will not install on your machine:

```bash
docker build -t order-console .
docker run --rm -p 3000:3000 -v order-data:/data order-console
```

Open http://localhost:3000. Data lives in the `order-data` volume, so it survives
container restarts.

## Develop

Two terminals:

```bash
npm run dev       # API on http://localhost:3000
npm run dev:web   # UI on http://localhost:5173 (proxies /api to the API)
```

## Test

```bash
npm test                    # unit, API, concurrency, multi-process, invariant, restart tests
npm run verify              # tests, then a real build, then the smoke script
npm run check:invariants    # consistency check against the live database
```

`npm run smoke` starts the **built** server on a free port with a temporary database,
replays the demo path over HTTP, restarts the server to prove persistence, checks the
web app is served, then runs the invariant checker. A requirement-to-test matrix is in
`docs/TEST_MATRIX.md`.

66 tests in 9 files

## API summary

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/products` | Catalogue with stock |
| POST | `/api/orders` | Place an order: `{ "items": [{ "productId": 4, "qty": 2 }] }` |
| GET | `/api/orders?q=&status=` | List newest first; `q` is a case-insensitive substring of the reference |
| GET | `/api/orders/:id` | Detail with items, total, timeline and `allowedActions` |
| POST | `/api/orders/:id/pack` | PLACED → PACKED |
| POST | `/api/orders/:id/ship` | PACKED → SHIPPED |
| POST | `/api/orders/:id/cancel` | PLACED or PACKED → CANCELLED, restores stock |

Errors are always `{ "error": { "code", "message", "details?" } }`:
400 `VALIDATION_ERROR` / `BAD_REQUEST`, 404 `NOT_FOUND`, 409 `INVALID_TRANSITION` or
`INSUFFICIENT_STOCK`, 500 `INTERNAL_ERROR`. A Postman collection is in
`docs/postman/`; import it to replay the failure cases without the UI.

## Design in brief

Express routes → services (transactions) → pure domain module (state machine, pricing)
→ SQLite via better-sqlite3 (WAL, foreign keys on). Full reasoning and trade-offs are
in `docs/DESIGN.md`. The three rules that matter:

1. Placement is one immediate transaction. Each line runs
   `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?` and must change
   exactly one row; any failure rolls everything back.
2. Transitions are table-driven from one source of truth; the SQL `IN (...)` list is
   generated from it.
3. Cancel updates the status conditionally and restores stock only if that update changed
   a row. A unique index on the stock ledger is a second guard.

## Assumptions

- A single store with one shared database file; no login, payments or deployment (per the brief).
- Prices are in USD, stored as integer cents; an order line keeps the price at placement time.
- Quantity per line must be a positive integer, at most 1000; duplicate lines are merged.
- Insufficient stock returns 409 (not 422).
- Order references (`ORD-000123`) come from the row id; a failed placement does not use one up.
- The catalogue is fixed seed data; there is no product management screen.

## Known gaps

- No authentication or authorization; references are sequential and guessable. In production:
  add authorization and an opaque public id.
- No pagination on the order list; fine for a demo, not for thousands of orders.
- SQLite allows one writer at a time. Right for one store; I would move to Postgres to scale.
- Stale tabs are handled by server-side conditional updates plus refetch, not optimistic
  locking or live updates.
- No partial fulfilment, returns after shipping, or editing an order after placement.
- UI has no automated tests; it was checked manually (see below).
- Basic accessibility only (labels, focus on dialog open, Escape to close); no full audit.

## What was not tested

- Automated UI or end-to-end browser tests (the UI was exercised manually on [OS / browsers]).
- Load or volume testing, or a network-mounted database file.
- Graceful shutdown on Windows (the smoke test kills the server abruptly, a harder
  durability check).
- Docker image not built or tested

## AI assistance

I built this with Claude (Anthropic) Free Plan a pairing assistant for design discussion, code
and test drafts. I reviewed, ran and adapted the code, and can explain every part of the
transaction logic. Libraries: Express, better-sqlite3, zod, React, Vite, Vitest, Supertest.