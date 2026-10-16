import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { dateTime, money } from '../format.js';

const NEXT = { PAID: { to: 'SHIPPED', label: 'Mark shipped' }, SHIPPED: { to: 'DELIVERED', label: 'Mark delivered' } };

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .get('/admin/orders')
      .then((d) => setOrders(d.items))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function advance(id, status) {
    setError('');
    try {
      await api.patch(`/admin/orders/${id}/status`, { status });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <h1>Orders</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!orders && !error && <p>Loading…</p>}
      {orders && orders.length === 0 && <p>No orders yet.</p>}
      {orders && orders.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Order</th><th>Date</th><th>Items</th><th>Total</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const next = NEXT[o.status];
                return (
                  <tr key={o.id}>
                    <td>{o.id.slice(0, 8)}</td>
                    <td>{dateTime(o.createdAt)}</td>
                    <td>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</td>
                    <td>{money(o.totalCents)}</td>
                    <td><span className={`badge ${o.status}`}>{o.status.replace('_', ' ')}</span></td>
                    <td>{next && <button type="button" className="small" onClick={() => advance(o.id, next.to)}>{next.label}</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
