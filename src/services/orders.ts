import type { Db } from '../db/connection.js';
import { parseOrderInput } from '../domain/order-input.js';
import {
  allowedActions,
  allowedFrom,
  targetStatus,
  type OrderAction,
  type OrderStatus,
} from '../domain/order-status.js';
import { lineTotalCents, orderTotalCents } from '../domain/pricing.js';
import { insufficientStock, invalidTransition, notFound, validationError } from '../errors.js';

export interface OrderItem {
  productId: number;
  name: string;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
}
export interface OrderEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  at: string;
}
export interface Order {
  id: number;
  ref: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  items: OrderItem[];
  allowedActions: OrderAction[];
  events: OrderEvent[];
}

export function getOrder(db: Db, id: number): Order {
  const row = db
    .prepare(
      'SELECT id, ref, status, total_cents AS totalCents, created_at AS createdAt FROM orders WHERE id = ?',
    )
    .get(id) as Omit<Order, 'items' | 'events' | 'allowedActions'> | undefined;
  if (!row) throw notFound(`Order ${id} not found`);

  const items = (
    db
      .prepare(
        `SELECT oi.product_id AS productId, p.name, oi.qty, oi.unit_price_cents AS unitPriceCents
         FROM order_items oi JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ? ORDER BY oi.product_id`,
      )
      .all(id) as Array<Omit<OrderItem, 'lineTotalCents'>>
  ).map((item) => ({ ...item, lineTotalCents: lineTotalCents(item) }));

  const events = db
    .prepare(
      'SELECT from_status AS fromStatus, to_status AS toStatus, at FROM order_events WHERE order_id = ? ORDER BY id',
    )
    .all(id) as OrderEvent[];

  return { ...row, items, events, allowedActions: allowedActions(row.status) };
}

interface ProductRow {
  id: number;
  name: string;
  priceCents: number;
}

interface Shortage {
  productId: number;
  name: string;
  requested: number;
  available: number;
}

export function placeOrder(db: Db, input: unknown): Order {
  const lines = parseOrderInput(input);

  const getProduct = db.prepare(
    'SELECT id, name, price_cents AS priceCents FROM products WHERE id = ?',
  );
  const getStock = db.prepare('SELECT stock FROM products WHERE id = ?');
  const deduct = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const insertOrder = db.prepare("INSERT INTO orders (status, total_cents) VALUES ('PLACED', ?)");
  const insertItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, qty, unit_price_cents) VALUES (?, ?, ?, ?)',
  );
  const insertMovement = db.prepare(
    "INSERT INTO stock_movements (product_id, order_id, delta, reason) VALUES (?, ?, ?, 'PLACE')",
  );
  const insertEvent = db.prepare(
    "INSERT INTO order_events (order_id, from_status, to_status) VALUES (?, NULL, 'PLACED')",
  );

  // One transaction: any throw rolls back the order, its lines, the ledger and all stock changes.
  const place = db.transaction((): number => {
    const priced = lines.map((line) => {
      const product = getProduct.get(line.productId) as ProductRow | undefined;
      if (!product) throw validationError(`Product ${line.productId} does not exist`);
      return { ...line, name: product.name, unitPriceCents: product.priceCents };
    });

    const orderId = Number(insertOrder.run(orderTotalCents(priced)).lastInsertRowid);

    const shortages: Shortage[] = [];
    for (const line of priced) {
      // Conditional update: succeeds only if enough stock remains, atomically.
      const result = deduct.run(line.qty, line.productId, line.qty);
      if (result.changes !== 1) {
        const { stock } = getStock.get(line.productId) as { stock: number };
        shortages.push({
          productId: line.productId,
          name: line.name,
          requested: line.qty,
          available: stock,
        });
        continue;
      }
      insertItem.run(orderId, line.productId, line.qty, line.unitPriceCents);
      insertMovement.run(line.productId, orderId, -line.qty);
    }

    if (shortages.length > 0) {
      const detail = shortages
        .map((s) => `${s.name} (requested ${s.requested}, available ${s.available})`)
        .join(', ');
      throw insufficientStock(`Not enough stock: ${detail}`, shortages);
    }

    insertEvent.run(orderId);
    return orderId;
  });

    return getOrder(db, place.immediate());
}

export function transitionOrder(db: Db, id: number, action: OrderAction): Order {
  const from = allowedFrom(action);
  const to = targetStatus(action);

  const getRow = db.prepare('SELECT ref, status FROM orders WHERE id = ?');
  // The IN list comes from the domain state machine, so SQL and rules cannot disagree.
  const update = db.prepare(
    `UPDATE orders SET status = ? WHERE id = ? AND status IN (${from.map(() => '?').join(', ')})`,
  );
  const getItems = db.prepare('SELECT product_id AS productId, qty FROM order_items WHERE order_id = ?');
  const restore = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  const insertMovement = db.prepare(
    "INSERT INTO stock_movements (product_id, order_id, delta, reason) VALUES (?, ?, ?, 'CANCEL')",
  );
  const insertEvent = db.prepare(
    'INSERT INTO order_events (order_id, from_status, to_status) VALUES (?, ?, ?)',
  );

  const run = db.transaction(() => {
    const row = getRow.get(id) as { ref: string; status: OrderStatus } | undefined;
    if (!row) throw notFound(`Order ${id} not found`);

    // Conditional update: only succeeds if the order is still in an allowed status.
    const result = update.run(to, id, ...from);
    if (result.changes !== 1) {
      throw invalidTransition(`Cannot ${action} order ${row.ref}: it is ${row.status}`);
    }

    // Reached only when the status really changed, so stock is restored exactly once.
    if (action === 'cancel') {
      const items = getItems.all(id) as Array<{ productId: number; qty: number }>;
      for (const item of items) {
        restore.run(item.qty, item.productId);
        insertMovement.run(item.productId, id, item.qty);
      }
    }

    insertEvent.run(id, row.status, to);
  });

  run.immediate();
  return getOrder(db, id);
}

export interface OrderSummary {
  id: number;
  ref: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  itemCount: number;
}

export function listOrders(
  db: Db,
  filters: { q?: string | undefined; status?: OrderStatus | undefined } = {},
): OrderSummary[] {
  const where: string[] = [];
  const params: unknown[] = [];

  const q = filters.q?.trim();
  if (q) {
    // Substring match on the reference; escape LIKE wildcards so '%' matches nothing special.
    where.push("o.ref LIKE ? ESCAPE '\\'");
    params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
  }
  if (filters.status) {
    where.push('o.status = ?');
    params.push(filters.status);
  }

  const sql = `SELECT o.id, o.ref, o.status, o.total_cents AS totalCents, o.created_at AS createdAt,
      (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = o.id) AS itemCount
    FROM orders o
    ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY o.id DESC`;

  return db.prepare(sql).all(...params) as OrderSummary[];
}