import type { Db } from '../db/connection.js';
import { parseOrderInput } from '../domain/order-input.js';
import { allowedActions, type OrderAction, type OrderStatus } from '../domain/order-status.js';
import { lineTotalCents, orderTotalCents } from '../domain/pricing.js';
import { insufficientStock, notFound, validationError } from '../errors.js';

export interface OrderItem {
  productId: number;
  name: string;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface Order {
  id: number;
  ref: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  items: OrderItem[];
  allowedActions: OrderAction[];
}

export function getOrder(db: Db, id: number): Order {
  const row = db
    .prepare(
      'SELECT id, ref, status, total_cents AS totalCents, created_at AS createdAt FROM orders WHERE id = ?',
    )
    .get(id) as Omit<Order, 'items' | 'allowedActions'> | undefined;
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

  return { ...row, items, allowedActions: allowedActions(row.status) };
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

  return getOrder(db, place());
}