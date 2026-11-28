import { openDb } from '../src/db/connection.js';
import { resetAndSeed } from '../src/db/seed.js';

const db = openDb();
resetAndSeed(db);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
console.log(`Seeded ${n} products into ${process.env.DB_PATH ?? 'data/orders.db'}`);
db.close();