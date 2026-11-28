# Design

## Goal
One browser console where staff create, find and fulfil orders without ever
accepting an order they cannot fulfil, and without stock drifting out of sync.

## Architecture
```
React UI (served as static files)
        │  HTTP / JSON
Express routes   – parse and validate input (zod), map errors to status codes
Services         – business rules and transactions
Repositories     – SQL only
Domain           – pure functions: state machine, pricing
SQLite (better-sqlite3) – single file, WAL mode, foreign keys on
```
The server serves the built UI, so judges run one command and there is no CORS.
`createApp(db)` takes the database as a parameter, so every test gets an
isolated temporary database.

## Order lifecycle
```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> PACKED: pack
  PACKED --> SHIPPED: ship
  PLACED --> CANCELLED: cancel
  PACKED --> CANCELLED: cancel
  SHIPPED --> [*]
  CANCELLED --> [*]
```
Transitions are driven by a table in the domain layer. Anything not in the table
returns 409, whatever the UI shows.

## Consistency rules
1. **Placement is one transaction.** Duplicate product lines are merged, quantities
   must be positive integers, and the total is computed on the server. Each line runs
   a conditional update (`stock = stock - ? WHERE stock >= ?`) and must change exactly
   one row. Any failure rolls back everything: no order, no stock change.
2. **Transitions are table-driven** and validated on the server.
3. **Cancellation restores stock exactly once.** The status update is conditional
   (`WHERE status IN ('PLACED','PACKED')`); stock is restored only if one row changed.
   A repeated cancel changes nothing and returns 409. A unique index on
   `stock_movements (order, product, reason)` backs this up at the database level.

## Data model
`products`, `orders`, `order_items` (unit price snapshotted per line),
`order_events` (status timeline), `stock_movements` (audit ledger of every
stock change). Money is stored as integer cents. The order reference
(`ORD-000123`) is a generated column derived from the order id.

## Decisions and trade-offs
| Decision | Why | Trade-off |
|---|---|---|
| SQLite | Real transactions, persistence and zero setup for reviewers | Single writer; fine for one store, Postgres at scale |
| Conditional UPDATE, not read-then-write | Atomic, safe under concurrent requests | Slightly less obvious SQL than check-then-act |
| Prices snapshotted on order lines | Old orders keep their totals if prices change | Duplicated price data |
| Sequential references | Readable aloud on a phone call, simple search | Guessable; acceptable without login |
| Stock ledger | Makes "restored exactly once" auditable | One extra table and write per change |
| ESM + TypeScript | Type safety on statuses and API shapes | `.js` import extensions and a build step |

## Testing approach
Unit tests for the state machine, API tests that bypass the UI, concurrency tests
for the last units of stock and for parallel cancels, an invariant check
(initial stock = current stock + units held by non-cancelled orders), and a
restart-persistence test. See the README for the requirement-to-test matrix.

## Known gaps
To be filled in as the project develops.