import { openDb } from '../src/db/connection.js';
import { AppError } from '../src/errors.js';
import { placeOrder, transitionOrder } from '../src/services/orders.js';

const [, , file, command, a, b] = process.argv;
const db = openDb(file);

try {
  if (command === 'place') {
    const order = placeOrder(db, { items: [{ productId: Number(a), qty: Number(b) }] });
    console.log(JSON.stringify({ ok: true, ref: order.ref }));
  } else if (command === 'cancel') {
    const order = transitionOrder(db, Number(a), 'cancel');
    console.log(JSON.stringify({ ok: true, ref: order.ref }));
  } else {
    throw new Error(`Unknown command ${String(command)}`);
  }
} catch (error) {
  if (error instanceof AppError) {
    console.log(JSON.stringify({ ok: false, code: error.code }));
  } else {
    console.error(error);
    process.exitCode = 1;
  }
} finally {
  db.close();
}