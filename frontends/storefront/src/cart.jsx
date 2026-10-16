import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const KEY = 'cart.v1';
const MAX_QTY = 20;
const CartContext = createContext(null);

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// The cart only keeps display data. Prices are always re-read from the server when the order is placed.
export function CartProvider({ children }) {
  const [items, setItems] = useState(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(items));
  }, [items]);

  const add = useCallback((product, quantity = 1) => {
    setItems((cur) => {
      const found = cur.find((i) => i.productId === product.id);
      if (found) {
        return cur.map((i) => (i.productId === product.id ? { ...i, quantity: Math.min(MAX_QTY, i.quantity + quantity) } : i));
      }
      return [
        ...cur,
        {
          productId: product.id,
          name: product.name,
          priceCents: product.priceCents,
          imageUrl: product.imageUrl,
          quantity: Math.min(MAX_QTY, quantity),
        },
      ];
    });
  }, []);

  const setQty = useCallback((productId, quantity) => {
    const q = Math.max(1, Math.min(MAX_QTY, Number(quantity) || 1));
    setItems((cur) => cur.map((i) => (i.productId === productId ? { ...i, quantity: q } : i)));
  }, []);

  const remove = useCallback((productId) => setItems((cur) => cur.filter((i) => i.productId !== productId)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({
      items,
      add,
      setQty,
      remove,
      clear,
      count: items.reduce((n, i) => n + i.quantity, 0),
      totalCents: items.reduce((n, i) => n + i.priceCents * i.quantity, 0),
    }),
    [items, add, setQty, remove, clear]
  );
  return <CartContext value={value}>{children}</CartContext>;
}

export const useCart = () => useContext(CartContext);
export { MAX_QTY };
