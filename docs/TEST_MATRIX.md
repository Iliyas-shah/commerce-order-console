# Test matrix

Requirement-to-test map. Run everything with `npm test` (66 tests, 9 files);
`npm run verify` adds a production build and the smoke script.

| File | Tests | Covers |
|---|---|---|
| `tests/db.test.ts` | 6 | Schema constraints, seed, generated reference, reopen |
| `tests/order-status.test.ts` | 16 | Every status/action pair, allowed actions |
| `tests/place-order.test.ts` | 13 | Placement transaction and validation |
| `tests/transitions.test.ts` | 9 | Pack, ship, cancel, exactly-once restore |
| `tests/api.test.ts` | 13 | HTTP layer, bypassing the UI |
| `tests/concurrency.test.ts` | 2 | Parallel requests in one process |
| `tests/multi-process.test.ts` | 2 | Separate OS processes on one database file |
| `tests/invariants.test.ts` | 4 | Consistency checker, random operations |
| `tests/persistence.test.ts` | 1 | Close and reopen, numbering continues |

## Challenge requirements

| Requirement | Test (file: name) |
|---|---|
| Catalogue has at least 5 products, one out of stock | db: seeds six products, one out of stock · api: lists six products, one out of stock |
| Multi-item order, total computed on the server | place-order: totals a multi-item order on the server · place-order: places an order, deducts stock and records the ledger and timeline |
| **Required: successful placement** | place-order: places an order... · api: creates an order and deducts stock · smoke: order placed (201, ORD-000001) |
| **Acceptance 1:** A=5, B=0, order 2×A + 1×B fails, A stays 5, no order | place-order: acceptance: rejects the whole order when one item is out of stock · api: same name · smoke: order with an out-of-stock item is rejected |
| **Required: insufficient stock** | the three tests above, plus place-order: checks duplicate lines against the combined quantity |
| Failed placement does not consume an order reference | place-order: does not consume an order reference when placement fails |
| Duplicate lines merged | place-order: merges duplicate lines into one |
| Quantity 0, negative, fractional, string or null rejected | place-order: rejects quantity %j (five cases) · api: returns 400 for bad quantities, empty orders and unreadable JSON |
| Empty order, missing body, unknown product rejected | place-order: rejects an empty order and an unknown product · api: same 400 test |
| Order keeps its price if the product price changes | place-order: keeps the price an order was placed at |
| Order list newest first, search by reference (case-insensitive, wildcards escaped) | api: lists newest first and searches by reference, ignoring case |
| Status filter, unknown status rejected | api: filters by status and rejects an unknown status |
| Detail: items, quantities, total, status, timeline, allowed actions | api: returns the detail with items, total, status, timeline and actions |
| Flow Placed → Packed → Shipped | transitions: moves PLACED to PACKED to SHIPPED and records each step · api: walks PLACED, PACKED, SHIPPED |
| Every valid and invalid transition pair | order-status: 12 generated `STATUS + action` tests, plus the 4 tests on skipping, cancel sources, allowed actions and type guards |
| **Required: invalid state change** (skipped step) | transitions: rejects a skipped step... · api: rejects a skipped step (PLACED to ship) with 409 · smoke: skipping a step is rejected |
| Cancel from Shipped rejected | transitions: rejects cancelling a SHIPPED order and changes nothing · api: rejects cancelling a shipped order |
| Pack twice, or any action on a cancelled order, rejected | transitions: rejects packing twice · rejects any action on a CANCELLED order |
| Cancel allowed from Placed and from Packed | transitions: acceptance: cancel restores stock once... · cancels from PACKED and restores stock |
| **Acceptance 2:** order 2×A, cancel, stock back to 5, second cancel does not raise it | transitions: acceptance: cancel restores stock once, and a repeated cancel does nothing · api: same name · smoke: cancel works and restores stock; repeated cancel is rejected |
| Every line of a multi-item order restored exactly | transitions: restores every line of a multi-item order exactly |
| Unknown order gives 404, non-numeric id gives 400 | transitions: returns 404 for an unknown order · api: not found and bad ids |
| Stock never goes negative; second CANCEL ledger row blocked | db: rejects negative stock · db: blocks a second CANCEL movement for the same order and product |
| Orders and stock survive a restart | db: keeps data after the database is closed and reopened · persistence: keeps orders, stock and numbering after the database is closed and reopened · smoke: orders, stock and numbering survive a restart of the built server |

## Reliability and proof of correctness

| Property | Test |
|---|---|
| Ten parallel orders for 3 units: exactly 3 succeed, stock 0 | concurrency: sells exactly the stock available when ten orders race for three units |
| Five parallel cancels of one order: exactly one wins, stock restored once | concurrency: restores stock once when five cancels of the same order race |
| Same two races across separate OS processes sharing one file (8 and 6 processes) | multi-process: both tests |
| Invariants hold on a fresh database and after 300 random operations (seeded, reproducible) | invariants: hold on a freshly seeded database · hold after 300 random operations, including failing ones |
| The invariant checker itself detects corruption | invariants: detect corruption · detect an order whose status disagrees with its timeline |
| Invariants also checked after every race and after the smoke run | concurrency, multi-process and smoke scripts call `checkInvariants` |
| Built server (`dist/server.js`) behaves the same as the source | `npm run smoke`: about 20 checks over HTTP, including restart |

## Not covered by automated tests

- The React UI (checked manually: demo path, phone width, two-tab stale order).
- Docker image build (see README).
- Load and volume testing.