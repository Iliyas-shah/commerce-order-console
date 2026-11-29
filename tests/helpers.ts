import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb, type Db } from '../src/db/connection.js';
import { seedIfEmpty } from '../src/db/seed.js';
import { AppError } from '../src/errors.js';

export interface TestDb {
  db: Db;
  file: string;
  cleanup: () => void;
}

export function createTestDb(): TestDb {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-'));
  const file = path.join(dir, 'test.db');
  const db = openDb(file);
  seedIfEmpty(db);
  return {
    db,
    file,
    cleanup: () => {
      if (db.open) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const stockOf = (db: Db, productId: number): number =>
  (db.prepare('SELECT stock FROM products WHERE id = ?').get(productId) as { stock: number }).stock;

export const countRows = (db: Db, table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

/** Runs fn and returns the AppError it throws; fails if nothing or something else is thrown. */
export function catchAppError(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('Expected an AppError but nothing was thrown');
}

// Seed ids: 1 Mouse(25) 2 Keyboard(12) 3 USB-C Hub(8) 4 Monitor(5) 5 Laptop Stand(3) 6 Webcam(0)
export const MOUSE = 1;
export const HUB = 3;
export const MONITOR = 4;
export const WEBCAM = 6;