import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { dateTime, money } from '../format.js';

const NEXT = { PAID: { to: 'SHIPPED', label: 'Mark as shipped' }, SHIPPED: { to: 'DELIVERED', label: 'Mark as delivered' } };

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .get('/seller/orders')
      .then((d) => setOrders(d.items))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function advance(id, status) {
    setError('');
    try {
      await api.patch(`/seller/orders/${id}/status`, { status });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <h1>Orders for my products</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!orders && !error && <p>Loading…</p>}
      {orders && orders.length === 0 && <p>No orders yet.</p>}
      <div className="stack">
        {orders &&
          orders.map((o) => {
            const next = NEXT[o.status];
            const subtotal = o.items.reduce((n, i) => n + i.unitPriceCents * i.quantity, 0);
            return (
              <section key={o.id} className="card" aria-label={`Order ${o.id}`}>
                <div className="row between">
                  <div>
                    <strong>Order {o.id.slice(0, 8)}</strong>
                    <div className="muted">{dateTime(o.createdAt)}</div>
                  </div>
                  <span className={`badge ${o.status}`}>{o.status}</span>
                </div>
                <p className="muted">Ship to: {o.shippingAddress}</p>
                <ul>
                  {o.items.map((i) => (
                    <li key={i.productId}>{i.quantity} × {i.name} ({money(i.unitPriceCents)})</li>
                  ))}
                </ul>
                <div className="row between">
                  <strong>Your items: {money(subtotal)}</strong>
                  {next && <button type="button" className="small" onClick={() => advance(o.id, next.to)}>{next.label}</button>}
                </div>
              </section>
            );
          })}
      </div>
    </>
  );
}
