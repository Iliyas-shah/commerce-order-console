import { execFile } from 'node:child_process';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById } from '../src/db/seed.js';
import { placeOrder } from '../src/services/orders.js';
import { MONITOR, countRows, createTestDb, stockOf, type TestDb } from './helpers.js';

const LAPTOP_STAND = 5; // seeded with 3 units
const WORKER = path.resolve('scripts', 'worker.ts');

interface WorkerResult {
  ok: boolean;
  code?: string;
  ref?: string;
}

function runWorker(file: string, ...args: string[]): Promise<WorkerResult> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', WORKER, file, ...args],
      (error, stdout, stderr) => {
        if (error) return reject(new Error(`worker failed: ${stderr || error.message}`));
        resolve(JSON.parse(stdout.trim().split('\n').pop() ?? '{}') as WorkerResult);
      },
    );
  });
}

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => t.cleanup());

describe('separate processes on one database file', () => {
  it('sells exactly three units when eight processes race for them', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => runWorker(t.file, 'place', String(LAPTOP_STAND), '1')),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => r.code === 'INSUFFICIENT_STOCK')).toHaveLength(5);
    expect(stockOf(t.db, LAPTOP_STAND)).toBe(0);
    expect(countRows(t.db, 'orders')).toBe(3);
    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  }, 60_000);

  it('restores stock once when six processes cancel the same order', async () => {
    const order = placeOrder(t.db, { items: [{ productId: MONITOR, qty: 2 }] });

    const results = await Promise.all(
      Array.from({ length: 6 }, () => runWorker(t.file, 'cancel', String(order.id))),
    );

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.code === 'INVALID_TRANSITION')).toHaveLength(5);
    expect(stockOf(t.db, MONITOR)).toBe(5);
    expect(countRows(t.db, "stock_movements WHERE reason = 'CANCEL'")).toBe(1);
    expect(checkInvariants(t.db, initialStockById())).toEqual([]);
  }, 60_000);
});