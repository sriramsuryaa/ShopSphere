import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useCart } from '../cart.jsx';
import { money } from '../format.js';

export default function Checkout() {
  const { items, totalCents, clear } = useCart();
  const navigate = useNavigate();
  const [address, setAddress] = useState('');
  const [card, setCard] = useState('4242 4242 4242 4242');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (items.length === 0) return <p>Your cart is empty. <Link to="/">Continue shopping</Link></p>;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/orders', {
        items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        shippingAddress: address,
        cardNumber: card,
      });
      clear();
      navigate('/orders');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Checkout</h1>
      <form className="form stack" onSubmit={submit}>
        <p className="price">Order total: {money(totalCents)}</p>
        <div>
          <label htmlFor="address">Shipping address</label>
          <textarea id="address" rows="3" required minLength={5} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div>
          <label htmlFor="card">Card number (demo)</label>
          <input id="card" inputMode="numeric" autoComplete="off" required value={card} onChange={(e) => setCard(e.target.value)} />
          <p className="muted">Mock payment: any number works, except numbers ending in 0000 which are declined.</p>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Placing order…' : 'Pay and place order'}</button>
      </form>
    </>
  );
}
