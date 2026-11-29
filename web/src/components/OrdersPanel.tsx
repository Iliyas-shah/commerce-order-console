import { useEffect, useState } from 'react';
import { api, errorMessage, type OrderStatus, type OrderSummary } from '../api';
import { dateTime, money } from '../format';
import { useToast } from '../toast';
import OrderDetail from './OrderDetail';
import StatusPill from './StatusPill';

const STATUSES: OrderStatus[] = ['PLACED', 'PACKED', 'SHIPPED', 'CANCELLED'];

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

interface Props {
  refreshKey: number;
  onChanged: () => void;
}

export default function OrdersPanel({ refreshKey, onChanged }: Props) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [listKey, setListKey] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const q = useDebounced(query.trim(), 300);
  const filtered = q !== '' || status !== '';

  useEffect(() => {
    let cancelled = false;
    api
      .orders({ q, status })
      .then((result) => {
        if (!cancelled) setOrders(result);
      })
      .catch((error) => {
        if (!cancelled) toast.error(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [q, status, refreshKey, listKey, toast]);

  return (
    <>
      <div className="section-head">
        <h2>Orders</h2>
      </div>

      <div className="toolbar">
        <input
          className="input"
          type="search"
          placeholder="Search by reference, e.g. ORD-000012"
          aria-label="Search orders by reference"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className="select"
          aria-label="Filter by status"
          value={status}
          onChange={(event) => setStatus(event.target.value as OrderStatus | '')}
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.charAt(0) + s.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </div>

      {orders === null && <p className="empty">Loading orders…</p>}

      {orders !== null && orders.length === 0 && (
        <div className="empty">
          <p>{filtered ? 'No orders match your search.' : 'No orders yet. Place one from the New order tab.'}</p>
          {filtered && (
            <button
              className="btn btn-small"
              onClick={() => {
                setQuery('');
                setStatus('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}

      <ul className="order-list">
        {orders?.map((order) => (
          <li key={order.id}>
            <button className="order-row" onClick={() => setSelectedId(order.id)}>
              <span className="order-ref">{order.ref}</span>
              <span className="order-total">{money(order.totalCents)}</span>
              <span className="order-meta">
                {order.itemCount} item{order.itemCount === 1 ? '' : 's'} · {dateTime(order.createdAt)}
              </span>
              <StatusPill status={order.status} />
            </button>
          </li>
        ))}
      </ul>

      {selectedId !== null && (
        <OrderDetail
          orderId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={() => {
            setListKey((key) => key + 1);
            onChanged();
          }}
        />
      )}
    </>
  );
}