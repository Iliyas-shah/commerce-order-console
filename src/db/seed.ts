import type { Db } from './connection.js';

export interface SeedProduct {
  name: string;
  priceCents: number;
  stock: number;
}

export const CATALOGUE: SeedProduct[] = [
  { name: 'Wireless Mouse', priceCents: 1999, stock: 25 },
  { name: 'Mechanical Keyboard', priceCents: 7499, stock: 12 },
  { name: 'USB-C Hub', priceCents: 3499, stock: 8 },
  { name: '27-inch Monitor', priceCents: 18999, stock: 5 },
  { name: 'Laptop Stand', priceCents: 2999, stock: 3 },
  { name: 'HD Webcam', priceCents: 4999, stock: 0 },
];

function insertCatalogue(db: Db): void {
  const insert = db.prepare(
    'INSERT INTO products (name, price_cents, stock) VALUES (@name, @priceCents, @stock)',
  );
  for (const p of CATALOGUE) insert.run(p);
}

/** Seeds only when the catalogue is empty. Returns true if it seeded. */
export function seedIfEmpty(db: Db): boolean {
  return db.transaction(() => {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
    if (n > 0) return false;
    insertCatalogue(db);
    return true;
  })();
}

/** Wipes everything and restores the known catalogue; ids restart at 1. */
export function resetAndSeed(db: Db): void {
  db.transaction(() => {
    for (const t of ['stock_movements', 'order_events', 'order_items', 'orders', 'products']) {
      db.exec(`DELETE FROM ${t}`);
    }
    db.exec('DELETE FROM sqlite_sequence');
    insertCatalogue(db);
  })();
}

/** Initial stock per product id for a freshly seeded database (ids follow catalogue order). */
export function initialStockById(): Map<number, number> {
  return new Map(CATALOGUE.map((p, i): [number, number] => [i + 1, p.stock]));
}