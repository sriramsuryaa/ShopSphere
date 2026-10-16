import { Link, useNavigate } from 'react-router-dom';
import { MAX_QTY, useCart } from '../cart.jsx';
import { money } from '../format.js';

export default function CartPage() {
  const { items, setQty, remove, totalCents } = useCart();
  const navigate = useNavigate();

  if (items.length === 0) {
    return (
      <>
        <h1>Your cart</h1>
        <p>Your cart is empty. <Link to="/">Continue shopping</Link></p>
      </>
    );
  }

  return (
    <>
      <h1>Your cart</h1>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Product</th><th>Price</th><th>Quantity</th><th>Subtotal</th><th><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.productId}>
                <td><Link to={`/products/${i.productId}`}>{i.name}</Link></td>
                <td>{money(i.priceCents)}</td>
                <td>
                  <label htmlFor={`q-${i.productId}`} className="sr-only">Quantity for {i.name}</label>
                  <input
                    id={`q-${i.productId}`}
                    className="qty"
                    type="number"
                    min="1"
                    max={MAX_QTY}
                    value={i.quantity}
                    onChange={(e) => setQty(i.productId, e.target.value)}
                  />
                </td>
                <td>{money(i.priceCents * i.quantity)}</td>
                <td><button type="button" className="secondary small" onClick={() => remove(i.productId)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row between" style={{ marginTop: '1rem' }}>
        <span className="price">Total: {money(totalCents)}</span>
        <button type="button" onClick={() => navigate('/checkout')}>Proceed to checkout</button>
      </div>
    </>
  );
}
