import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { money } from '../format.js';

const EMPTY = { name: '', description: '', price: '', stock: '0', category: 'general', imageUrl: '' };

export default function Products() {
  const [products, setProducts] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get('/seller/products')
      .then((d) => setProducts(d.items))
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  function edit(p) {
    setEditingId(p.id);
    setMessage('');
    setForm({
      name: p.name,
      description: p.description,
      price: (p.priceCents / 100).toFixed(2),
      stock: String(p.stock),
      category: p.category,
      imageUrl: p.imageUrl,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const body = {
      name: form.name,
      description: form.description,
      priceCents: Math.round(parseFloat(form.price) * 100),
      stock: parseInt(form.stock, 10),
      category: form.category,
      imageUrl: form.imageUrl,
    };
    try {
      if (editingId) await api.put(`/products/${editingId}`, body);
      else await api.post('/products', body);
      setMessage(editingId ? 'Product updated.' : 'Product created.');
      reset();
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(p) {
    if (!window.confirm(`Delete "${p.name}"?`)) return;
    setError('');
    try {
      await api.del(`/products/${p.id}`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <h1>My products</h1>

      <form className="card form wide stack" onSubmit={submit} aria-label={editingId ? 'Edit product' : 'New product'}>
        <h2 style={{ margin: 0 }}>{editingId ? 'Edit product' : 'Add a product'}</h2>
        <div>
          <label htmlFor="name">Name</label>
          <input id="name" required minLength={2} maxLength={150} value={form.name} onChange={set('name')} />
        </div>
        <div>
          <label htmlFor="description">Description</label>
          <textarea id="description" rows="3" maxLength={2000} value={form.description} onChange={set('description')} />
        </div>
        <div className="row">
          <div style={{ flex: 1 }}>
            <label htmlFor="price">Price (USD)</label>
            <input id="price" type="number" step="0.01" min="0.01" required value={form.price} onChange={set('price')} />
          </div>
          <div style={{ flex: 1 }}>
            <label htmlFor="stock">Stock</label>
            <input id="stock" type="number" min="0" step="1" required value={form.stock} onChange={set('stock')} />
          </div>
          <div style={{ flex: 1 }}>
            <label htmlFor="category">Category</label>
            <input id="category" required maxLength={50} value={form.category} onChange={set('category')} />
          </div>
        </div>
        <div>
          <label htmlFor="imageUrl">Image URL (optional)</label>
          <input id="imageUrl" type="url" maxLength={500} value={form.imageUrl} onChange={set('imageUrl')} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="success" role="status">{message}</p>}
        <div className="row">
          <button type="submit" disabled={busy}>{editingId ? 'Save changes' : 'Create product'}</button>
          {editingId && <button type="button" className="secondary" onClick={reset}>Cancel edit</button>}
        </div>
      </form>

      <h2>Catalog</h2>
      {!products && !error && <p>Loading…</p>}
      {products && products.length === 0 && <p>You have no products yet.</p>}
      {products && products.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.category}</td>
                  <td>{money(p.priceCents)}</td>
                  <td>{p.stock}</td>
                  <td>
                    <div className="row">
                      <button type="button" className="secondary small" onClick={() => edit(p)}>Edit</button>
                      <button type="button" className="danger small" onClick={() => remove(p)}>Delete</button>
                    </div>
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
