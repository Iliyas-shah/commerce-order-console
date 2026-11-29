import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, type Order, type OrderAction, type OrderStatus } from '../api';
import { dateTime, money } from '../format';
import { useToast } from '../toast';
import StatusPill from './StatusPill';

const label = (status: OrderStatus): string => status.charAt(0) + status.slice(1).toLowerCase();

interface Props {
  orderId: number;
  onClose: () => void;
  onChanged: () => void;
}

export default function OrderDetail({ orderId, onClose, onChanged }: Props) {
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<OrderAction | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const inFlight = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Always load the order fresh by id; never trust list data.
  useEffect(() => {
    let cancelled = false;
    api
      .order(orderId)
      .then((result) => {
        if (!cancelled) setOrder(result);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  // Another tab may have changed this order: refetch when the window regains focus.
  useEffect(() => {
    const onFocus = () => {
      api.order(orderId).then(setOrder).catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [orderId]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(action: OrderAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    try {
      const updated = await api.act(orderId, action);
      setOrder(updated);
      toast.success(`${updated.ref} is now ${label(updated.status)}`);
    } catch (error) {
      // For example a 409 because another tab already changed this order:
      // show the server's message, then reload so the buttons match the real state.
      toast.error(errorMessage(error));
      try {
        setOrder(await api.order(orderId));
      } catch {
        // the toast above already told the user something went wrong
      }
    } finally {
      setConfirmCancel(false);
      inFlight.current = false;
      setBusy(null);
      onChanged(); // refresh the list and the catalogue stock either way
    }
  }

  return (
    <div
      className="overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="order-title">
        <div className="sheet-header">
          <div>
            <h3 id="order-title">{order?.ref ?? `Order ${orderId}`}</h3>
            {order && (
              <>
                <StatusPill status={order.status} />{' '}
                <span className="order-meta">Placed {dateTime(order.createdAt)}</span>
              </>
            )}
          </div>
          <button ref={closeRef} className="btn btn-small" onClick={onClose}>
            Close
          </button>
        </div>

        {loadError && <p className="empty">{loadError}</p>}
        {!order && !loadError && <p className="empty">Loading…</p>}

        {order && (
          <>
            <table className="items">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Qty</th>
                  <th className="num">Price</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) => (
                  <tr key={item.productId}>
                    <td>{item.name}</td>
                    <td className="num">{item.qty}</td>
                    <td className="num">{money(item.unitPriceCents)}</td>
                    <td className="num">{money(item.lineTotalCents)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Order total</td>
                  <td className="num">{money(order.totalCents)}</td>
                </tr>
              </tfoot>
            </table>

            <h4>History</h4>
            <ol className="timeline">
              {order.events.map((event, index) => (
                <li key={index}>
                  <strong>
                    {event.fromStatus
                      ? `${label(event.fromStatus)} → ${label(event.toStatus)}`
                      : label(event.toStatus)}
                  </strong>
                  <div className="order-meta">{dateTime(event.at)}</div>
                </li>
              ))}
            </ol>

            {confirmCancel ? (
              <div className="confirm" role="alert">
                <p>
                  <strong>Cancel {order.ref}?</strong> The stock for these items will be returned to the
                  catalogue.
                </p>
                <div className="actions">
                  <button className="btn" disabled={busy !== null} onClick={() => setConfirmCancel(false)}>
                    Keep order
                  </button>
                  <button className="btn btn-danger" disabled={busy !== null} onClick={() => void run('cancel')}>
                    {busy === 'cancel' ? 'Cancelling…' : 'Yes, cancel order'}
                  </button>
                </div>
              </div>
            ) : order.allowedActions.length === 0 ? (
              <p className="order-meta">This order is {label(order.status)} and can no longer be changed.</p>
            ) : (
              <div className="actions">
                {order.allowedActions.includes('pack') && (
                  <button className="btn btn-primary" disabled={busy !== null} onClick={() => void run('pack')}>
                    {busy === 'pack' ? 'Packing…' : 'Mark as packed'}
                  </button>
                )}
                {order.allowedActions.includes('ship') && (
                  <button className="btn btn-primary" disabled={busy !== null} onClick={() => void run('ship')}>
                    {busy === 'ship' ? 'Shipping…' : 'Mark as shipped'}
                  </button>
                )}
                {order.allowedActions.includes('cancel') && (
                  <button className="btn btn-danger" disabled={busy !== null} onClick={() => setConfirmCancel(true)}>
                    Cancel order
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}