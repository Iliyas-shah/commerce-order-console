import express, { type ErrorRequestHandler } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './db/connection.js';
import { ORDER_ACTIONS, isOrderStatus, type OrderStatus } from './domain/order-status.js';
import { AppError, notFound, validationError } from './errors.js';
import { getOrder, listOrders, placeOrder, transitionOrder } from './services/orders.js';
import { listProducts } from './services/products.js';

export interface AppOptions {
  /** Folder with the built web app. Defaults to web/dist next to where the server starts. */
  webDir?: string;
}

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id < 1) {
    throw validationError('Order id must be a positive integer');
  }
  return id;
}

function parseStatus(raw: unknown): OrderStatus | undefined {
  if (raw === undefined || raw === '') return undefined;
  if (typeof raw !== 'string' || !isOrderStatus(raw)) {
    throw validationError(`Unknown status filter '${String(raw)}'`);
  }
  return raw;
}

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res
      .status(err.httpStatus)
      .json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }

  // Client errors raised by Express itself, such as malformed JSON.
  const status = (err as { status?: unknown }).status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    res.status(status).json({
      error: { code: 'BAD_REQUEST', message: 'The request could not be read. Is the body valid JSON?' },
    });
    return;
  }

  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } });
};

export function createApp(db: Db, options: AppOptions = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();

  api.get('/products', (_req, res) => {
    res.json({ products: listProducts(db) });
  });

  api.get('/orders', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ orders: listOrders(db, { q, status: parseStatus(req.query.status) }) });
  });

  api.get('/orders/:id', (req, res) => {
    res.json({ order: getOrder(db, parseId(req.params.id)) });
  });

  api.post('/orders', (req, res) => {
    const order = placeOrder(db, req.body);
    res.status(201).location(`/api/orders/${order.id}`).json({ order });
  });

  // pack, ship and cancel all go through the same state-machine-driven service.
  for (const action of ORDER_ACTIONS) {
    api.post(`/orders/:id/${action}`, (req, res) => {
      res.json({ order: transitionOrder(db, parseId(req.params.id), action) });
    });
  }

  api.use((_req, _res, next) => next(notFound('Route not found')));
  app.use('/api', api);

  const webDir = options.webDir ?? path.resolve(process.cwd(), 'web', 'dist');
  if (fs.existsSync(webDir)) app.use(express.static(webDir));

  app.use(errorHandler);
  return app;
}