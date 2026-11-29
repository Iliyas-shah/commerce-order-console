import type { Db } from '../db/connection.js';

export interface Product {
  id: number;
  name: string;
  priceCents: number;
  stock: number;
}

export function listProducts(db: Db): Product[] {
  return db
    .prepare('SELECT id, name, price_cents AS priceCents, stock FROM products ORDER BY id')
    .all() as Product[];
}