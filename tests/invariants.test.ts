import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById } from '../src/db/seed.js';
import { ORDER_ACTIONS } from '../src/domain/order-status.js';
import { AppError } from '../src/errors.js';
import { listOrders, placeOrder, transitionOrder } from '../src/services/orders.js';
import { createTestDb, type TestDb } from './helpers.js';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

// Small seeded generator so a failing run can be reproduced exactly.
function makeRng(seed: number) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

describe('invariants', () => {
  it('hold on a freshly seeded database', () => {
    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  });

  it('hold after 300 random operations, including failing ones', () => {
    const rand = makeRng(42);
    const pick = (n: number) => Math.floor(rand() * n);

    for (let i = 0; i < 300; i++) {
      try {
        if (rand() < 0.5) {
          const items = [{ productId: 1 + pick(6), qty: 1 + pick(4) }];
          if (rand() < 0.4) items.push({ productId: 1 + pick(6), qty: 1 + pick(4) });
          placeOrder(t.db, { items });
        } else {
          const orders = listOrders(t.db);
          if (orders.length > 0) {
            transitionOrder(t.db, orders[pick(orders.length)].id, ORDER_ACTIONS[pick(3)]);
          }
        }
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
      }
    }

    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  });

  it('detect corruption (so the checker itself is trustworthy)', () => {
    placeOrder(t.db, { items: [{ productId: 4, qty: 2 }] });
    t.db.prepare('UPDATE products SET stock = stock + 1 WHERE id = 4').run();

    const problems = checkInvariants(t.db, initialStockById());
    expect(problems.length).toBeGreaterThan(0);
  });

  it('detect an order whose status disagrees with its timeline', () => {
    const order = placeOrder(t.db, { items: [{ productId: 4, qty: 1 }] });
    t.db.prepare("UPDATE orders SET status = 'SHIPPED' WHERE id = ?").run(order.id);

    expect(checkInvariants(t.db).some((p) => p.includes('latest event'))).toBe(true);
  });
});