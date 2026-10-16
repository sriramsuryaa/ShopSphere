import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Users from './pages/Users.jsx';
import Products from './pages/Products.jsx';
import Orders from './pages/Orders.jsx';
import Payments from './pages/Payments.jsx';

export default function App() {
  const { user, loading, logout } = useAuth();
  if (loading) return <main><p>Loading…</p></main>;

  if (!user) {
    return (
      <>
        <nav className="nav" aria-label="Main">
          <span className="brand">Admin Console</span>
        </nav>
        <main>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </main>
      </>
    );
  }

  return (
    <>
      <nav className="nav" aria-label="Main">
        <Link to="/" className="brand">Admin Console</Link>
        <NavLink to="/" end>Dashboard</NavLink>
        <NavLink to="/users">Users</NavLink>
        <NavLink to="/products">Products</NavLink>
        <NavLink to="/orders">Orders</NavLink>
        <NavLink to="/payments">Payments</NavLink>
        <span className="spacer" />
        <span>{user.name}</span>
        <button type="button" className="link" onClick={logout}>Sign out</button>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/users" element={<Users />} />
          <Route path="/products" element={<Products />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
