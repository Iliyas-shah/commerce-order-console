import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, type Db } from '../src/db/connection.js';
import { resetAndSeed, seedIfEmpty } from '../src/db/seed.js';

let dir: string;
let file: string;
let db: Db;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-'));
  file = path.join(dir, 'test.db');
  db = openDb(file);
});

afterEach(() => {
  if (db.open) db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const count = (d: Db, table: string) =>
  (d.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('database setup', () => {
  it('seeds six products, one out of stock, and only once', () => {
    expect(seedIfEmpty(db)).toBe(true);
    expect(seedIfEmpty(db)).toBe(false);
    expect(count(db, 'products')).toBe(6);
    expect(count(db, 'products WHERE stock = 0')).toBe(1);
  });

  it('resetAndSeed is repeatable and restarts ids', () => {
    resetAndSeed(db);
    resetAndSeed(db);
    expect(count(db, 'products')).toBe(6);
    const first = db.prepare('SELECT MIN(id) AS id FROM products').get() as { id: number };
    expect(first.id).toBe(1);
  });

  it('rejects negative stock', () => {
    seedIfEmpty(db);
    expect(() => db.prepare('UPDATE products SET stock = -1 WHERE id = 1').run()).toThrow(/CHECK/);
  });

  it('derives a readable order reference', () => {
    db.prepare("INSERT INTO orders (status, total_cents) VALUES ('PLACED', 0)").run();
    const row = db.prepare('SELECT ref FROM orders WHERE id = 1').get() as { ref: string };
    expect(row.ref).toBe('ORD-000001');
  });

  it('blocks a second CANCEL movement for the same order and product', () => {
    seedIfEmpty(db);
    db.prepare("INSERT INTO orders (status, total_cents) VALUES ('PLACED', 0)").run();
    const add = db.prepare(
      "INSERT INTO stock_movements (product_id, order_id, delta, reason) VALUES (1, 1, 2, 'CANCEL')",
    );
    add.run();
    expect(() => add.run()).toThrow(/UNIQUE/);
  });

  it('keeps data after the database is closed and reopened', () => {
    seedIfEmpty(db);
    db.close();
    db = openDb(file);
    expect(count(db, 'products')).toBe(6);
  });
});