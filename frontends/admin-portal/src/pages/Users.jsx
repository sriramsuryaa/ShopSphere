import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { dateTime } from '../format.js';

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api
      .get('/admin/users')
      .then((d) => setUsers(d.items))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function toggle(u) {
    setError('');
    try {
      await api.patch(`/admin/users/${u.id}`, { active: !u.active });
      load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <h1>Users</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!users && !error && <p>Loading…</p>}
      {users && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{u.role}</td>
                  <td><span className={`badge ${u.active ? 'active' : 'disabled'}`}>{u.active ? 'active' : 'disabled'}</span></td>
                  <td>{dateTime(u.created_at)}</td>
                  <td>
                    {u.id !== me.id && (
                      <button type="button" className={`small ${u.active ? 'danger' : ''}`} onClick={() => toggle(u)}>
                        {u.active ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
