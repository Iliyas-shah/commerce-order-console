import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db/connection.js';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById, seedIfEmpty } from '../src/db/seed.js';
import { placeOrder, transitionOrder } from '../src/services/orders.js';
import { MONITOR, createTestDb, stockOf, type TestDb } from './helpers.js';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

describe('restart', () => {
  it('keeps orders, stock and numbering after the database is closed and reopened', async () => {
    const shipped = placeOrder(t.db, { items: [{ productId: MONITOR, qty: 1 }] });
    transitionOrder(t.db, shipped.id, 'pack');
    transitionOrder(t.db, shipped.id, 'ship');
    const cancelled = placeOrder(t.db, { items: [{ productId: MONITOR, qty: 2 }] });
    transitionOrder(t.db, cancelled.id, 'cancel');
    const stockBefore = stockOf(t.db, MONITOR);

    t.db.close(); // simulate the app stopping
    const reopened = openDb(t.file); // and starting again
    expect(seedIfEmpty(reopened)).toBe(false); // existing data is never reseeded

    const app = createApp(reopened);
    const list = await request(app).get('/api/orders');
    expect(list.body.orders.map((o: { ref: string; status: string }) => [o.ref, o.status])).toEqual([
      ['ORD-000002', 'CANCELLED'],
      ['ORD-000001', 'SHIPPED'],
    ]);
    expect(stockOf(reopened, MONITOR)).toBe(stockBefore);
    expect(checkInvariants(reopened, initialStockById())).toEqual([]);

    const next = await request(app)
      .post('/api/orders')
      .send({ items: [{ productId: MONITOR, qty: 1 }] });
    expect(next.body.order.ref).toBe('ORD-000003');

    reopened.close();
  });
});