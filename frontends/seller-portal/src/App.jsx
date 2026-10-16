import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Products from './pages/Products.jsx';
import Orders from './pages/Orders.jsx';
import { Login, Register } from './pages/AuthPages.jsx';

export default function App() {
  const { user, loading, logout } = useAuth();
  if (loading) return <main><p>Loading…</p></main>;

  if (!user) {
    return (
      <>
        <nav className="nav" aria-label="Main">
          <Link to="/login" className="brand">Seller Center</Link>
        </nav>
        <main>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </main>
      </>
    );
  }

  return (
    <>
      <nav className="nav" aria-label="Main">
        <Link to="/" className="brand">Seller Center</Link>
        <NavLink to="/" end>My products</NavLink>
        <NavLink to="/orders">Orders</NavLink>
        <span className="spacer" />
        <span>{user.name}</span>
        <button type="button" className="link" onClick={logout}>Sign out</button>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Products />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
