import type { Db } from './connection.js';

/**
 * Returns a list of consistency violations; an empty list means the data is consistent.
 * Pass the initial stock per product id (for a freshly seeded database) to also check
 * that no unit has been created or lost.
 */
export function checkInvariants(db: Db, initialStock?: ReadonlyMap<number, number>): string[] {
  const problems: string[] = [];

  const products = db
    .prepare(
      `SELECT p.id, p.name, p.stock,
        COALESCE((SELECT SUM(delta) FROM stock_movements WHERE product_id = p.id), 0) AS ledger,
        COALESCE((SELECT SUM(oi.qty) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                  WHERE oi.product_id = p.id AND o.status != 'CANCELLED'), 0) AS held
       FROM products p`,
    )
    .all() as Array<{ id: number; name: string; stock: number; ledger: number; held: number }>;

  for (const p of products) {
    if (p.stock < 0) problems.push(`${p.name}: negative stock ${p.stock}`);
    if (p.ledger + p.held !== 0) {
      problems.push(`${p.name}: ledger sums to ${p.ledger} but ${p.held} units are held by active orders`);
    }
    const initial = initialStock?.get(p.id);
    if (initial !== undefined && p.stock + p.held !== initial) {
      problems.push(`${p.name}: stock ${p.stock} + held ${p.held} should equal initial ${initial}`);
    }
  }

  const badTotals = db
    .prepare(
      `SELECT o.ref FROM orders o
       WHERE o.total_cents != COALESCE((SELECT SUM(qty * unit_price_cents) FROM order_items WHERE order_id = o.id), 0)`,
    )
    .all() as Array<{ ref: string }>;
  for (const row of badTotals) problems.push(`${row.ref}: total does not match its lines`);

  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE o.status = 'CANCELLED') AS cancelledLines,
        (SELECT COUNT(*) FROM stock_movements WHERE reason = 'CANCEL') AS cancelRows`,
    )
    .get() as { cancelledLines: number; cancelRows: number };
  if (counts.cancelledLines !== counts.cancelRows) {
    problems.push(
      `${counts.cancelledLines} cancelled order lines but ${counts.cancelRows} CANCEL ledger rows`,
    );
  }

  const badStatus = db
    .prepare(
      `SELECT o.ref FROM orders o
       WHERE o.status != (SELECT to_status FROM order_events e WHERE e.order_id = o.id ORDER BY e.id DESC LIMIT 1)`,
    )
    .all() as Array<{ ref: string }>;
  for (const row of badStatus) problems.push(`${row.ref}: status does not match its latest event`);

  return problems;
}