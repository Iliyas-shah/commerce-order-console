import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getOrder, placeOrder } from '../src/services/orders.js';
import {
  HUB,
  MONITOR,
  MOUSE,
  WEBCAM,
  catchAppError,
  countRows,
  createTestDb,
  stockOf,
  type TestDb,
} from './helpers.js';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

describe('placeOrder', () => {
  it('places an order, deducts stock and records the ledger and timeline', () => {
    const order = placeOrder(t.db, { items: [{ productId: MONITOR, qty: 2 }] });

    expect(order.ref).toBe('ORD-000001');
    expect(order.status).toBe('PLACED');
    expect(order.totalCents).toBe(2 * 18999);
    expect(order.items).toHaveLength(1);
    expect(order.allowedActions).toEqual(['pack', 'cancel']);
    expect(stockOf(t.db, MONITOR)).toBe(3);
    expect(countRows(t.db, 'stock_movements')).toBe(1);
    expect(countRows(t.db, 'order_events')).toBe(1);
  });

  it('totals a multi-item order on the server', () => {
    const order = placeOrder(t.db, {
      items: [
        { productId: MOUSE, qty: 2 },
        { productId: HUB, qty: 1 },
      ],
    });
    expect(order.totalCents).toBe(2 * 1999 + 3499);
    expect(stockOf(t.db, MOUSE)).toBe(23);
    expect(stockOf(t.db, HUB)).toBe(7);
  });

  it('acceptance: rejects the whole order when one item is out of stock', () => {
    // A (Monitor) has 5 units, B (Webcam) has 0.
    const error = catchAppError(() =>
      placeOrder(t.db, {
        items: [
          { productId: MONITOR, qty: 2 },
          { productId: WEBCAM, qty: 1 },
        ],
      }),
    );

    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(error.httpStatus).toBe(409);
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(stockOf(t.db, WEBCAM)).toBe(0);
    expect(countRows(t.db, 'orders')).toBe(0);
    expect(countRows(t.db, 'order_items')).toBe(0);
    expect(countRows(t.db, 'stock_movements')).toBe(0);
    expect(countRows(t.db, 'order_events')).toBe(0);
  });

  it('does not consume an order reference when placement fails', () => {
    catchAppError(() => placeOrder(t.db, { items: [{ productId: WEBCAM, qty: 1 }] }));
    const order = placeOrder(t.db, { items: [{ productId: MOUSE, qty: 1 }] });
    expect(order.ref).toBe('ORD-000001');
  });

  it('merges duplicate lines into one', () => {
    const order = placeOrder(t.db, {
      items: [
        { productId: MONITOR, qty: 2 },
        { productId: MONITOR, qty: 3 },
      ],
    });
    expect(order.items).toHaveLength(1);
    expect(order.items[0]?.qty).toBe(5);
    expect(stockOf(t.db, MONITOR)).toBe(0);
  });

  it('checks duplicate lines against the combined quantity', () => {
    const error = catchAppError(() =>
      placeOrder(t.db, {
        items: [
          { productId: MONITOR, qty: 3 },
          { productId: MONITOR, qty: 3 },
        ],
      }),
    );
    expect(error.code).toBe('INSUFFICIENT_STOCK');
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(countRows(t.db, 'orders')).toBe(0);
  });

  it.each([0, -1, 1.5, '2', null])('rejects quantity %j', (qty) => {
    const error = catchAppError(() => placeOrder(t.db, { items: [{ productId: MONITOR, qty }] }));
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.httpStatus).toBe(400);
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(countRows(t.db, 'orders')).toBe(0);
  });

  it('rejects an empty order and an unknown product', () => {
    expect(catchAppError(() => placeOrder(t.db, { items: [] })).httpStatus).toBe(400);
    expect(catchAppError(() => placeOrder(t.db, {})).httpStatus).toBe(400);
    expect(
      catchAppError(() => placeOrder(t.db, { items: [{ productId: 999, qty: 1 }] })).httpStatus,
    ).toBe(400);
    expect(countRows(t.db, 'orders')).toBe(0);
  });

  it('keeps the price an order was placed at', () => {
    const order = placeOrder(t.db, { items: [{ productId: MONITOR, qty: 1 }] });
    t.db.prepare('UPDATE products SET price_cents = 99999 WHERE id = ?').run(MONITOR);

    const again = getOrder(t.db, order.id);
    expect(again.totalCents).toBe(18999);
    expect(again.items[0]?.unitPriceCents).toBe(18999);
  });
});