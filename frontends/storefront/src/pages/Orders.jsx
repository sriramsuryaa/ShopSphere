import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { dateTime, money } from '../format.js';

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .get('/orders')
      .then((d) => setOrders(d.items))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function cancel(id) {
    if (!window.confirm('Cancel this order and refund the payment?')) return;
    setError('');
    try {
      await api.post(`/orders/${id}/cancel`);
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <h1>My orders</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!orders && !error && <p>Loading…</p>}
      {orders && orders.length === 0 && <p>You have not placed any orders yet.</p>}
      <div className="stack">
        {orders &&
          orders.map((o) => (
            <section key={o.id} className="card" aria-label={`Order ${o.id}`}>
              <div className="row between">
                <div>
                  <strong>Order {o.id.slice(0, 8)}</strong>
                  <div className="muted">{dateTime(o.createdAt)}</div>
                </div>
                <span className={`badge ${o.status}`}>{o.status.replace('_', ' ')}</span>
              </div>
              <ul>
                {o.items.map((i) => (
                  <li key={i.productId}>{i.quantity} × {i.name} ({money(i.unitPriceCents)})</li>
                ))}
              </ul>
              <div className="row between">
                <strong>Total: {money(o.totalCents)}</strong>
                {o.status === 'PAID' && (
                  <button type="button" className="danger small" onClick={() => cancel(o.id)}>Cancel order</button>
                )}
              </div>
            </section>
          ))}
      </div>
    </>
  );
}
