import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById } from '../src/db/seed.js';
import { MONITOR, countRows, createTestDb, stockOf, type TestDb } from './helpers.js';

const LAPTOP_STAND = 5; // seeded with 3 units

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

describe('parallel HTTP requests', () => {
  it('sells exactly the stock available when ten orders race for three units', async () => {
    const app = createApp(t.db);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app)
          .post('/api/orders')
          .send({ items: [{ productId: LAPTOP_STAND, qty: 1 }] }),
      ),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    expect(stockOf(t.db, LAPTOP_STAND)).toBe(0);
    expect(countRows(t.db, 'orders')).toBe(3);
    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  });

  it('restores stock once when five cancels of the same order race', async () => {
    const app = createApp(t.db);
    const placed = await request(app)
      .post('/api/orders')
      .send({ items: [{ productId: MONITOR, qty: 2 }] });
    const id = placed.body.order.id as number;

    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post(`/api/orders/${id}/cancel`)),
    );

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(countRows(t.db, "stock_movements WHERE reason = 'CANCEL'")).toBe(1);
    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  });
});