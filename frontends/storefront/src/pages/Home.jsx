import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useCart } from '../cart.jsx';
import { money } from '../format.js';

const LIMIT = 8;

export default function Home() {
  const { add } = useCart();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState([]);
  const [data, setData] = useState({ items: [], total: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/products/categories').then((d) => setCategories(d.items)).catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ page, limit: LIMIT });
    if (q) params.set('q', q);
    if (category) params.set('category', category);
    setLoading(true);
    api
      .get(`/products?${params}`)
      .then((d) => alive && (setData(d), setError('')))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [q, category, page]);

  const pages = Math.max(1, Math.ceil(data.total / LIMIT));

  return (
    <>
      <h1>Products</h1>
      <form
        className="row"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQ(search.trim());
        }}
      >
        <div style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor="search" className="sr-only">Search products</label>
          <input id="search" placeholder="Search products" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div>
          <label htmlFor="category" className="sr-only">Category</label>
          <select
            id="category"
            value={category}
            onChange={(e) => {
              setPage(1);
              setCategory(e.target.value);
            }}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <button type="submit">Search</button>
      </form>

      <div aria-live="polite" style={{ marginTop: '1rem' }}>
        {error && <p className="error" role="alert">{error}</p>}
        {loading && <p>Loading…</p>}
        {!loading && !error && data.items.length === 0 && <p>No products found.</p>}
      </div>

      <div className="grid">
        {data.items.map((p) => (
          <article key={p.id} className="card product-card">
            <Link to={`/products/${p.id}`}>
              <img src={p.imageUrl} alt={p.name} loading="lazy" />
            </Link>
            <h2 style={{ margin: 0 }}><Link to={`/products/${p.id}`}>{p.name}</Link></h2>
            <span className="muted">{p.category}</span>
            <span className="price">{money(p.priceCents)}</span>
            {p.stock > 0 ? (
              <button type="button" onClick={() => add(p)}>Add to cart</button>
            ) : (
              <button type="button" disabled>Out of stock</button>
            )}
          </article>
        ))}
      </div>

      {pages > 1 && (
        <div className="row" style={{ marginTop: '1rem' }}>
          <button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}
