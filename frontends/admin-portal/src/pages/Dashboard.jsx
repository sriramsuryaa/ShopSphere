import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { money } from '../format.js';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/stats')
      .then(setStats)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <>
      <h1>Dashboard</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!stats && !error && <p>Loading…</p>}
      {stats && (
        <>
          <div className="stats">
            <div className="card stat"><div className="muted">Total orders</div><div className="value">{stats.totalOrders}</div></div>
            <div className="card stat"><div className="muted">Revenue</div><div className="value">{money(stats.revenueCents)}</div></div>
          </div>
          <h2>Orders by status</h2>
          {Object.keys(stats.byStatus).length === 0 && <p>No orders yet.</p>}
          <div className="row">
            {Object.entries(stats.byStatus).map(([status, n]) => (
              <span key={status} className={`badge ${status}`}>{status.replace('_', ' ')}: {n}</span>
            ))}
          </div>
        </>
      )}
    </>
  );
}
