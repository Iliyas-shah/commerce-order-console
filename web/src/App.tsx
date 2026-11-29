import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, type Product } from './api';
import NewOrder from './components/NewOrder';
import OrdersPanel from './components/OrdersPanel';
import { ToastProvider, useToast } from './toast';

function Console() {
  const toast = useToast();
  const [view, setView] = useState<'new' | 'orders'>('new');
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [ordersKey, setOrdersKey] = useState(0);

  const refreshProducts = useCallback(async () => {
    try {
      setProducts(await api.products());
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setLoadingProducts(false);
    }
  }, [toast]);

  useEffect(() => {
    void refreshProducts();
  }, [refreshProducts]);

  // Another tab or person may have changed things: refresh when this window regains focus.
  useEffect(() => {
    const onFocus = () => {
      void refreshProducts();
      setOrdersKey((key) => key + 1);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshProducts]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Order Console</h1>
        <nav className="segmented" aria-label="Sections">
          <button className={view === 'new' ? 'active' : ''} onClick={() => setView('new')}>
            New order
          </button>
          <button className={view === 'orders' ? 'active' : ''} onClick={() => setView('orders')}>
            Orders
          </button>
        </nav>
      </header>

      <main className="layout" data-view={view}>
        <section className="panel panel-new">
          <NewOrder
            products={products}
            loading={loadingProducts}
            onRefreshProducts={() => void refreshProducts()}
            onPlaced={() => {
              void refreshProducts();
              setOrdersKey((key) => key + 1);
              setView('orders');
            }}
          />
        </section>
        <section className="panel panel-orders">
          <OrdersPanel refreshKey={ordersKey} onChanged={() => void refreshProducts()} />
        </section>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Console />
    </ToastProvider>
  );
}