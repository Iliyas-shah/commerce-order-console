import { useEffect, useState } from 'react';
import { api, errorMessage, type OrderSummary } from '../api';
import { dateTime, money } from '../format';
import { useToast } from '../toast';
import StatusPill from './StatusPill';

export default function OrdersPanel({ refreshKey }: { refreshKey: number }) {
  const toast = useToast();
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .orders()
      .then((result) => {
        if (!cancelled) setOrders(result);
      })
      .catch((error) => toast.error(errorMessage(error)));
    return () => {
      cancelled = true;
    };
  }, [refreshKey, toast]);

  return (
    <>
      <div className="section-head">
        <h2>Orders</h2>
      </div>
      {orders === null && <p className="empty">Loading orders…</p>}
      {orders !== null && orders.length === 0 && <p className="empty">No orders yet.</p>}
      <ul className="order-list">
        {orders?.map((order) => (
          <li key={order.id} className="order-row">
            <span className="order-ref">{order.ref}</span>
            <span className="order-total">{money(order.totalCents)}</span>
            <span className="order-meta">
              {order.itemCount} item{order.itemCount === 1 ? '' : 's'} · {dateTime(order.createdAt)}
            </span>
            <StatusPill status={order.status} />
          </li>
        ))}
      </ul>
    </>
  );
}