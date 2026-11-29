import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { MONITOR, WEBCAM, createTestDb, type TestDb } from './helpers.js';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

const api = () => request(createApp(t.db));

async function place(qty = 2) {
  const res = await api()
    .post('/api/orders')
    .send({ items: [{ productId: MONITOR, qty }] });
  return res.body.order as { id: number; ref: string; status: string };
}

async function stockOf(productId: number) {
  const res = await api().get('/api/products');
  const products = res.body.products as Array<{ id: number; stock: number }>;
  return products.find((p) => p.id === productId)?.stock;
}

describe('catalogue', () => {
  it('lists six products, one out of stock', async () => {
    const res = await api().get('/api/products');
    expect(res.status).toBe(200);
    expect(res.body.products).toHaveLength(6);
    expect(res.body.products.filter((p: { stock: number }) => p.stock === 0)).toHaveLength(1);
  });
});

describe('placing orders', () => {
  it('creates an order and deducts stock', async () => {
    const res = await api()
      .post('/api/orders')
      .send({ items: [{ productId: MONITOR, qty: 2 }] });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe('/api/orders/1');
    expect(res.body.order.ref).toBe('ORD-000001');
    expect(res.body.order.allowedActions).toEqual(['pack', 'cancel']);
    expect(await stockOf(MONITOR)).toBe(3);
  });

  it('acceptance: rejects the whole order when one item is out of stock', async () => {
    const res = await api()
      .post('/api/orders')
      .send({
        items: [
          { productId: MONITOR, qty: 2 },
          { productId: WEBCAM, qty: 1 },
        ],
      });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.error.message).toContain('HD Webcam');
    expect(await stockOf(MONITOR)).toBe(5);
    expect((await api().get('/api/orders')).body.orders).toHaveLength(0);
  });

  it('returns 400 for bad quantities, empty orders and unreadable JSON', async () => {
    const bad = [{ productId: MONITOR, qty: 0 }, { productId: MONITOR, qty: 1.5 }];
    for (const item of bad) {
      const res = await api().post('/api/orders').send({ items: [item] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await api().post('/api/orders').send({ items: [] })).status).toBe(400);
    expect((await api().post('/api/orders')).status).toBe(400);

    const malformed = await api()
      .post('/api/orders')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(malformed.status).toBe(400);
    expect(await stockOf(MONITOR)).toBe(5);
  });
});

describe('fulfilment rules are enforced by the server', () => {
  it('walks PLACED, PACKED, SHIPPED', async () => {
    const order = await place();
    expect((await api().post(`/api/orders/${order.id}/pack`)).body.order.status).toBe('PACKED');
    const shipped = await api().post(`/api/orders/${order.id}/ship`);
    expect(shipped.status).toBe(200);
    expect(shipped.body.order.status).toBe('SHIPPED');
    expect(shipped.body.order.allowedActions).toEqual([]);
  });

  it('rejects a skipped step (PLACED to ship) with 409', async () => {
    const order = await place();
    const res = await api().post(`/api/orders/${order.id}/ship`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
    expect((await api().get(`/api/orders/${order.id}`)).body.order.status).toBe('PLACED');
  });

  it('acceptance: cancel restores stock once and a repeat is rejected', async () => {
    const order = await place(2);
    expect(await stockOf(MONITOR)).toBe(3);

    expect((await api().post(`/api/orders/${order.id}/cancel`)).status).toBe(200);
    expect(await stockOf(MONITOR)).toBe(5);

    const again = await api().post(`/api/orders/${order.id}/cancel`);
    expect(again.status).toBe(409);
    expect(await stockOf(MONITOR)).toBe(5);
  });

  it('rejects cancelling a shipped order', async () => {
    const order = await place();
    await api().post(`/api/orders/${order.id}/pack`);
    await api().post(`/api/orders/${order.id}/ship`);

    const res = await api().post(`/api/orders/${order.id}/cancel`);
    expect(res.status).toBe(409);
    expect(await stockOf(MONITOR)).toBe(3);
  });
});

describe('finding orders', () => {
  it('returns the detail with items, total, status, timeline and actions', async () => {
    const order = await place(2);
    await api().post(`/api/orders/${order.id}/pack`);

    const res = await api().get(`/api/orders/${order.id}`);
    expect(res.status).toBe(200);
    expect(res.body.order.items).toHaveLength(1);
    expect(res.body.order.items[0].qty).toBe(2);
    expect(res.body.order.totalCents).toBe(2 * 18999);
    expect(res.body.order.status).toBe('PACKED');
    expect(res.body.order.events).toHaveLength(2);
    expect(res.body.order.allowedActions).toEqual(['ship', 'cancel']);
  });

  it('lists newest first and searches by reference, ignoring case', async () => {
    await place(1);
    await place(1);

    const all = await api().get('/api/orders');
    expect(all.body.orders.map((o: { ref: string }) => o.ref)).toEqual(['ORD-000002', 'ORD-000001']);

    const one = await api().get('/api/orders').query({ q: 'ord-000002' });
    expect(one.body.orders).toHaveLength(1);
    expect(one.body.orders[0].ref).toBe('ORD-000002');

    expect((await api().get('/api/orders').query({ q: '%' })).body.orders).toHaveLength(0);
  });

  it('filters by status and rejects an unknown status', async () => {
    const first = await place(1);
    await place(1);
    await api().post(`/api/orders/${first.id}/pack`);

    const packed = await api().get('/api/orders').query({ status: 'PACKED' });
    expect(packed.body.orders).toHaveLength(1);
    expect(packed.body.orders[0].id).toBe(first.id);

    expect((await api().get('/api/orders').query({ status: 'BOGUS' })).status).toBe(400);
  });
});

describe('not found and bad ids', () => {
  it('returns 404 for a missing order, action target or route', async () => {
    expect((await api().get('/api/orders/999')).status).toBe(404);
    expect((await api().post('/api/orders/999/cancel')).status).toBe(404);
    expect((await api().get('/api/nope')).status).toBe(404);
  });

  it('returns 400 for a non-numeric order id', async () => {
    expect((await api().get('/api/orders/abc')).status).toBe(400);
  });
});