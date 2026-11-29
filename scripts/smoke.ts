import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db/connection.js';
import { checkInvariants } from '../src/db/invariants.js';
import { initialStockById } from '../src/db/seed.js';

const SERVER = path.resolve('dist', 'server.js');
const MONITOR = 4; // seeded with 5 units
const WEBCAM = 6; // seeded with 0 units

type Json = any;

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures++;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

function startServer(port: number, dbPath: string): ChildProcess {
  return spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

async function waitUntilUp(base: string): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${base}/api/products`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Server did not start within 15 seconds');
}

function stopServer(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill();
  });
}

async function call(
  base: string,
  method: string,
  urlPath: string,
  body?: unknown,
): Promise<{ status: number; body: Json }> {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Json };
}

async function main(): Promise<void> {
  if (!fs.existsSync(SERVER)) {
    console.error('dist/server.js not found. Run `npm run build` first (or use `npm run verify`).');
    process.exit(1);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-smoke-'));
  const dbPath = path.join(dir, 'smoke.db');
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  let server: ChildProcess | undefined;

  const stockOf = async (productId: number): Promise<number> => {
    const res = await call(base, 'GET', '/api/products');
    return res.body.products.find((p: { id: number }) => p.id === productId).stock;
  };

  try {
    server = startServer(port, dbPath);
    await waitUntilUp(base);
    console.log(`Smoke test against the built server on port ${port}\n`);

    // Catalogue
    const products = await call(base, 'GET', '/api/products');
    check('catalogue has 6 products', products.body.products.length === 6);
    check('monitor starts at 5, webcam at 0', (await stockOf(MONITOR)) === 5 && (await stockOf(WEBCAM)) === 0);

    // Acceptance example 1: whole order rejected, nothing changes
    const rejected = await call(base, 'POST', '/api/orders', {
      items: [
        { productId: MONITOR, qty: 2 },
        { productId: WEBCAM, qty: 1 },
      ],
    });
    check('order with an out-of-stock item is rejected (409)', rejected.status === 409 && rejected.body.error.code === 'INSUFFICIENT_STOCK');
    check('stock unchanged and no order created after rejection', (await stockOf(MONITOR)) === 5 && (await call(base, 'GET', '/api/orders')).body.orders.length === 0);

    // Happy path
    const first = await call(base, 'POST', '/api/orders', { items: [{ productId: MONITOR, qty: 2 }] });
    check('order placed (201, ORD-000001)', first.status === 201 && first.body.order.ref === 'ORD-000001');
    check('stock deducted on placement', (await stockOf(MONITOR)) === 3);
    check('skipping a step (ship from PLACED) is rejected', (await call(base, 'POST', '/api/orders/1/ship')).status === 409);
    check('pack works', (await call(base, 'POST', '/api/orders/1/pack')).body.order?.status === 'PACKED');
    check('ship works', (await call(base, 'POST', '/api/orders/1/ship')).body.order?.status === 'SHIPPED');
    check('cancelling a shipped order is rejected', (await call(base, 'POST', '/api/orders/1/cancel')).status === 409);

    // Acceptance example 2: cancel restores once
    const second = await call(base, 'POST', '/api/orders', { items: [{ productId: MONITOR, qty: 2 }] });
    check('second order placed, stock now 1', second.body.order.ref === 'ORD-000002' && (await stockOf(MONITOR)) === 1);
    check('cancel works and restores stock to 3', (await call(base, 'POST', '/api/orders/2/cancel')).body.order?.status === 'CANCELLED' && (await stockOf(MONITOR)) === 3);
    check('repeated cancel is rejected and stock stays 3', (await call(base, 'POST', '/api/orders/2/cancel')).status === 409 && (await stockOf(MONITOR)) === 3);

    // Restart: stop the server and start it again on the same database file
    await stopServer(server);
    server = startServer(port, dbPath);
    await waitUntilUp(base);

    const afterRestart = await call(base, 'GET', '/api/orders');
    const summary = afterRestart.body.orders.map((o: { ref: string; status: string }) => `${o.ref}:${o.status}`);
    check('orders survive a restart', summary.join(',') === 'ORD-000002:CANCELLED,ORD-000001:SHIPPED', summary.join(','));
    check('stock survives a restart', (await stockOf(MONITOR)) === 3);
    const third = await call(base, 'POST', '/api/orders', { items: [{ productId: MONITOR, qty: 1 }] });
    check('numbering continues after restart (ORD-000003)', third.body.order?.ref === 'ORD-000003');

    const page = await fetch(`${base}/`);
    check('web app is served at /', page.ok && (await page.text()).includes('id="root"'));

    // Stop the server, then verify the stored data directly
    await stopServer(server);
    const db = openDb(dbPath);
    const problems = checkInvariants(db, initialStockById());
    db.close();
    check('invariants hold on the stored data', problems.length === 0, problems.join('; '));
  } finally {
    if (server) await stopServer(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(failures === 0 ? '\nSmoke test passed.' : `\nSmoke test FAILED (${failures} check(s)).`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});