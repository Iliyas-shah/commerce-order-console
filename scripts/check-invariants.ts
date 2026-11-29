import { openDb } from '../src/db/connection.js';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById } from '../src/db/seed.js';

// Use --seeded only on a database created by `npm run seed`, to also verify initial stock.
const seeded = process.argv.includes('--seeded');
const db = openDb();
const problems = checkInvariants(db, seeded ? initialStockById() : undefined);
db.close();

if (problems.length === 0) {
  console.log('All invariants hold.');
} else {
  console.error(`Invariant violations:\n- ${problems.join('\n- ')}`);
  process.exitCode = 1;
}