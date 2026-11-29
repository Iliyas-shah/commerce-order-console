import { useRef, useState } from 'react';
import { api, errorMessage, type Order, type Product } from '../api';
import { money } from '../format';
import { useToast } from '../toast';

const LOW_STOCK = 5;

interface Props {
  products: Product[];
  loading: boolean;
  onPlaced: (order: Order) => void;
  onRefreshProducts: () => void;
}

function StockBadge({ stock }: { stock: number }) {
  if (stock === 0) return <span className="badge badge-out">Out of stock</span>;
  if (stock <= LOW_STOCK) return <span className="badge badge-low">Only {stock} left</span>;
  return <span className="badge badge-ok">{stock} in stock</span>;
}

export default function NewOrder({ products, loading, onPlaced, onRefreshProducts }: Props) {
  const toast = useToast();
  const [cart, setCart] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  const qtyOf = (product: Product) => Math.min(cart[product.id] ?? 0, product.stock);

  // Quantities are clamped to current stock; the server still re-validates everything.
  const lines = products.flatMap((product) => {
    const qty = qtyOf(product);
    return qty > 0 ? [{ product, qty }] : [];
  });
  const total = lines.reduce((sum, line) => sum + line.qty * line.product.priceCents, 0);

  const setQty = (product: Product, qty: number) =>
    setCart((current) => ({ ...current, [product.id]: Math.max(0, Math.min(qty, product.stock)) }));

  async function submit() {
    if (lines.length === 0 || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      const order = await api.placeOrder(
        lines.map((line) => ({ productId: line.product.id, qty: line.qty })),
      );
      setCart({});
      toast.success(`Order ${order.ref} placed`);
      onPlaced(order);
    } catch (error) {
      toast.error(errorMessage(error));
      onRefreshProducts(); // stock may have changed since this page loaded
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="section-head">
        <h2>Catalogue</h2>
        <button className="btn btn-small" onClick={onRefreshProducts}>
          Refresh stock
        </button>
      </div>

      {loading && products.length === 0 && <p className="empty">Loading catalogue…</p>}
      {!loading && products.length === 0 && <p className="empty">No products available.</p>}

      <div className="products">
        {products.map((product) => {
          const qty = qtyOf(product);
          const unavailable = product.stock === 0;
          return (
            <div key={product.id} className={`product${unavailable ? ' unavailable' : ''}`}>
              <div>
                <div className="product-name">{product.name}</div>
                <div className="product-price">{money(product.priceCents)}</div>
              </div>
              <StockBadge stock={product.stock} />
              {unavailable ? (
                <button className="btn" disabled>
                  Unavailable
                </button>
              ) : qty === 0 ? (
                <button className="btn" onClick={() => setQty(product, 1)}>
                  Add to order
                </button>
              ) : (
                <div className="stepper">
                  <button
                    className="btn"
                    aria-label={`Remove one ${product.name}`}
                    onClick={() => setQty(product, qty - 1)}
                  >
                    −
                  </button>
                  <output aria-label={`${product.name} quantity`}>{qty}</output>
                  <button
                    className="btn"
                    aria-label={`Add one ${product.name}`}
                    disabled={qty >= product.stock}
                    onClick={() => setQty(product, qty + 1)}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="cart">
        <h2>Your order</h2>
        {lines.length === 0 ? (
          <p className="empty">Add products to start an order.</p>
        ) : (
          <ul className="cart-lines">
            {lines.map((line) => (
              <li key={line.product.id} className="cart-line">
                <span>
                  {line.qty} × {line.product.name}
                </span>
                <span>{money(line.qty * line.product.priceCents)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="cart-total">
          <span>Total</span>
          <span>{money(total)}</span>
        </div>
        <div className="cart-actions">
          <button className="btn" disabled={lines.length === 0 || submitting} onClick={() => setCart({})}>
            Clear
          </button>
          <button
            className="btn btn-primary"
            disabled={lines.length === 0 || submitting}
            onClick={() => void submit()}
          >
            {submitting ? 'Placing…' : 'Place order'}
          </button>
        </div>
      </div>
    </>
  );
}