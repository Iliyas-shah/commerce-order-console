export type OrderStatus = 'PLACED' | 'PACKED' | 'SHIPPED' | 'CANCELLED';
export type OrderAction = 'pack' | 'ship' | 'cancel';

export interface Product {
  id: number;
  name: string;
  priceCents: number;
  stock: number;
}

export interface OrderItem {
  productId: number;
  name: string;
  qty: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface OrderEvent {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  at: string;
}

export interface Order {
  id: number;
  ref: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  items: OrderItem[];
  events: OrderEvent[];
  allowedActions: OrderAction[];
}

export interface OrderSummary {
  id: number;
  ref: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  itemCount: number;
}

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 0, 'Cannot reach the server. Is it running?');
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code ?? 'UNKNOWN', res.status, err?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  products: () => request<{ products: Product[] }>('GET', '/api/products').then((r) => r.products),

  orders: (filters: { q?: string; status?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    const qs = params.toString();
    return request<{ orders: OrderSummary[] }>('GET', `/api/orders${qs ? `?${qs}` : ''}`).then(
      (r) => r.orders,
    );
  },

  order: (id: number) => request<{ order: Order }>('GET', `/api/orders/${id}`).then((r) => r.order),

  placeOrder: (items: Array<{ productId: number; qty: number }>) =>
    request<{ order: Order }>('POST', '/api/orders', { items }).then((r) => r.order),

  act: (id: number, action: OrderAction) =>
    request<{ order: Order }>('POST', `/api/orders/${id}/${action}`).then((r) => r.order),
};