import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { dateTime, money } from '../format.js';

export default function Payments() {
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/payments')
      .then((d) => setPayments(d.items))
      .catch((e) => setError(e.message));
  }, []);

  return (
    <>
      <h1>Payments</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!payments && !error && <p>Loading…</p>}
      {payments && payments.length === 0 && <p>No payments yet.</p>}
      {payments && payments.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Payment</th><th>Order</th><th>Amount</th><th>Card</th><th>Status</th><th>Date</th></tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{p.id.slice(0, 8)}</td>
                  <td>{p.orderId.slice(0, 8)}</td>
                  <td>{money(p.amountCents)}</td>
                  <td>•••• {p.cardLast4}</td>
                  <td><span className={`badge ${p.status}`}>{p.status}</span></td>
                  <td>{dateTime(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
