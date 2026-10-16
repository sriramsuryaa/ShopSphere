import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { MAX_QTY, useCart } from '../cart.jsx';
import { money } from '../format.js';

export default function ProductPage() {
  const { id } = useParams();
  const { add } = useCart();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api
      .get(`/products/${id}`)
      .then((d) => alive && setProduct(d.product))
      .catch((e) => alive && setError(e.status === 404 ? 'Product not found.' : e.message));
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!product) return <p>Loading…</p>;

  const max = Math.min(MAX_QTY, product.stock);
  return (
    <div className="detail card">
      <img src={product.imageUrl} alt={product.name} />
      <div className="stack">
        <h1>{product.name}</h1>
        <p className="muted">{product.category}</p>
        <p>{product.description}</p>
        <p className="price">{money(product.priceCents)}</p>
        <p className="muted">{product.stock > 0 ? `${product.stock} in stock` : 'Out of stock'}</p>
        {product.stock > 0 && (
          <div className="row">
            <label htmlFor="qty" className="sr-only">Quantity</label>
            <input
              id="qty"
              className="qty"
              type="number"
              min="1"
              max={max}
              value={qty}
              onChange={(e) => setQty(Math.max(1, Math.min(max, Number(e.target.value) || 1)))}
            />
            <button type="button" onClick={() => add(product, qty)}>Add to cart</button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                add(product, qty);
                navigate('/cart');
              }}
            >
              Buy now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
