import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getOrder, placeOrder, transitionOrder } from '../src/services/orders.js';
import {
  HUB,
  MONITOR,
  MOUSE,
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

const placeMonitors = (qty = 2) => placeOrder(t.db, { items: [{ productId: MONITOR, qty }] });
const cancelRows = () => countRows(t.db, "stock_movements WHERE reason = 'CANCEL'");

describe('order lifecycle', () => {
  it('moves PLACED to PACKED to SHIPPED and records each step', () => {
    const order = placeMonitors();

    expect(transitionOrder(t.db, order.id, 'pack').status).toBe('PACKED');
    const shipped = transitionOrder(t.db, order.id, 'ship');

    expect(shipped.status).toBe('SHIPPED');
    expect(shipped.allowedActions).toEqual([]);
    expect(countRows(t.db, 'order_events')).toBe(3);
    expect(stockOf(t.db, MONITOR)).toBe(3); // packing and shipping never touch stock
  });

  it('acceptance: cancel restores stock once, and a repeated cancel does nothing', () => {
    const order = placeMonitors(2);
    expect(stockOf(t.db, MONITOR)).toBe(3);

    const cancelled = transitionOrder(t.db, order.id, 'cancel');
    expect(cancelled.status).toBe('CANCELLED');
    expect(stockOf(t.db, MONITOR)).toBe(5);

    const error = catchAppError(() => transitionOrder(t.db, order.id, 'cancel'));
    expect(error.code).toBe('INVALID_TRANSITION');
    expect(error.httpStatus).toBe(409);
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(cancelRows()).toBe(1);
    expect(countRows(t.db, 'stock_movements')).toBe(2); // one PLACE and one CANCEL
  });

  it('cancels from PACKED and restores stock', () => {
    const order = placeMonitors(2);
    transitionOrder(t.db, order.id, 'pack');

    expect(transitionOrder(t.db, order.id, 'cancel').status).toBe('CANCELLED');
    expect(stockOf(t.db, MONITOR)).toBe(5);
  });

  it('restores every line of a multi-item order exactly', () => {
    const order = placeOrder(t.db, {
      items: [
        { productId: MOUSE, qty: 4 },
        { productId: HUB, qty: 2 },
      ],
    });
    transitionOrder(t.db, order.id, 'cancel');

    expect(stockOf(t.db, MOUSE)).toBe(25);
    expect(stockOf(t.db, HUB)).toBe(8);
    expect(cancelRows()).toBe(2);
  });

  it('rejects cancelling a SHIPPED order and changes nothing', () => {
    const order = placeMonitors(2);
    transitionOrder(t.db, order.id, 'pack');
    transitionOrder(t.db, order.id, 'ship');

    const error = catchAppError(() => transitionOrder(t.db, order.id, 'cancel'));
    expect(error.code).toBe('INVALID_TRANSITION');
    expect(getOrder(t.db, order.id).status).toBe('SHIPPED');
    expect(stockOf(t.db, MONITOR)).toBe(3);
    expect(cancelRows()).toBe(0);
  });

  it('rejects a skipped step (PLACED cannot ship) and leaves the order alone', () => {
    const order = placeMonitors();
    const error = catchAppError(() => transitionOrder(t.db, order.id, 'ship'));

    expect(error.code).toBe('INVALID_TRANSITION');
    expect(error.httpStatus).toBe(409);
    expect(getOrder(t.db, order.id).status).toBe('PLACED');
    expect(countRows(t.db, 'order_events')).toBe(1); // only the placement event
  });

  it('rejects packing twice', () => {
    const order = placeMonitors();
    transitionOrder(t.db, order.id, 'pack');
    expect(catchAppError(() => transitionOrder(t.db, order.id, 'pack')).httpStatus).toBe(409);
  });

  it('rejects any action on a CANCELLED order', () => {
    const order = placeMonitors();
    transitionOrder(t.db, order.id, 'cancel');
    expect(catchAppError(() => transitionOrder(t.db, order.id, 'pack')).httpStatus).toBe(409);
  });

  it('returns 404 for an unknown order', () => {
    const error = catchAppError(() => transitionOrder(t.db, 999, 'cancel'));
    expect(error.code).toBe('NOT_FOUND');
    expect(error.httpStatus).toBe(404);
  });
});