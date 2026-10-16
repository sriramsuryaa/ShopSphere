const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const { z } = require('zod');
const { internalOnly, requireRole, validate, isUuid, notFound, errorHandler } = require('./middleware');

// Order lifecycle: PENDING -> PAID -> SHIPPED -> DELIVERED, PAID -> CANCELLED, PENDING -> PAYMENT_FAILED
const FULFILMENT_NEXT = { PAID: 'SHIPPED', SHIPPED: 'DELIVERED' };
const VISIBLE_TO_SELLER = ['PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const REVENUE_STATUSES = ['PAID', 'SHIPPED', 'DELIVERED'];

const createOrderSchema = z.object({
  items: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) }))
    .min(1)
    .max(30),
  shippingAddress: z.string().trim().min(5).max(500),
  cardNumber: z
    .string()
    .transform((s) => s.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{12,19}$/, 'Invalid card number')),
});
const statusSchema = z.object({ status: z.enum(['SHIPPED', 'DELIVERED']) });

const toOrderDto = (o, items) => ({
  id: o.id,
  userId: o.user_id,
  status: o.status,
  totalCents: o.total_cents,
  shippingAddress: o.shipping_address,
  items: items.map((i) => ({
    productId: i.product_id,
    sellerId: i.seller_id,
    name: i.name,
    unitPriceCents: i.unit_price_cents,
    quantity: i.quantity,
  })),
  createdAt: o.created_at,
  updatedAt: o.updated_at,
});

function createApp({ pool, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(morgan(':method :url :status - :response-time ms'));
  app.use(express.json({ limit: '50kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'order-service' }));
  app.use(internalOnly(config.internalToken));

  // ---- helpers ----
  async function post(baseUrl, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-token': config.internalToken },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function itemsFor(orders, sellerId) {
    if (!orders.length) return [];
    const ids = orders.map((o) => o.id);
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
    const params = [...ids];
    let sql = `SELECT * FROM order_items WHERE order_id IN (${placeholders})`;
    if (sellerId) {
      params.push(sellerId);
      sql += ` AND seller_id = $${params.length}`;
    }
    const { rows } = await pool.query(sql, params);
    return orders.map((o) => toOrderDto(o, rows.filter((i) => i.order_id === o.id)));
  }

  async function oneOrder(id, sellerId) {
    const { rows } = await pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    if (!rows[0]) return null;
    return (await itemsFor(rows, sellerId))[0];
  }

  const releaseStock = (lines) =>
    post(config.productServiceUrl, '/internal/products/release', {
      items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
    }).catch((err) => console.error('stock release failed', err.message));

  async function setStatus(id, from, to) {
    const { rows } = await pool.query(
      'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 AND status = $3 RETURNING *',
      [to, id, from]
    );
    return rows[0] || null;
  }

  // ---- customer ----
  app.post('/api/orders', requireRole('customer', 'seller', 'admin'), validate(createOrderSchema), async (req, res) => {
    const { items, shippingAddress, cardNumber } = req.valid;
    const userId = req.user.id;

    // merge duplicate lines
    const qty = new Map();
    for (const i of items) qty.set(i.productId, (qty.get(i.productId) || 0) + i.quantity);
    const ids = [...qty.keys()];

    // 1. price everything server-side (never trust client prices)
    let catalog;
    try {
      const r = await post(config.productServiceUrl, '/internal/products/batch', { ids });
      if (!r.ok) throw new Error(`product-service ${r.status}`);
      catalog = new Map(r.data.items.map((p) => [p.id, p]));
    } catch (err) {
      console.error('product lookup failed', err.message);
      return res.status(502).json({ error: 'Product service unavailable' });
    }
    const lines = [];
    for (const id of ids) {
      const p = catalog.get(id);
      if (!p) return res.status(400).json({ error: 'One or more products no longer exist', productId: id });
      lines.push({ productId: id, sellerId: p.sellerId, name: p.name, unitPriceCents: p.priceCents, quantity: qty.get(id) });
    }
    const totalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);

    // 2. reserve stock (all or nothing)
    try {
      const r = await post(config.productServiceUrl, '/internal/products/reserve', {
        items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      });
      if (r.status === 409) {
        const bad = lines.find((l) => l.productId === r.data.productId);
        return res.status(409).json({ error: `Insufficient stock${bad ? ` for "${bad.name}"` : ''}`, productId: r.data.productId });
      }
      if (!r.ok) throw new Error(`product-service ${r.status}`);
    } catch (err) {
      console.error('stock reservation failed', err.message);
      return res.status(502).json({ error: 'Product service unavailable' });
    }

    // 3. persist the order as PENDING
    const orderId = crypto.randomUUID();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO orders (id, user_id, status, total_cents, shipping_address) VALUES ($1,$2,$3,$4,$5)', [
        orderId,
        userId,
        'PENDING',
        totalCents,
        shippingAddress,
      ]);
      for (const l of lines) {
        await client.query(
          'INSERT INTO order_items (id, order_id, product_id, seller_id, name, unit_price_cents, quantity) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [crypto.randomUUID(), orderId, l.productId, l.sellerId, l.name, l.unitPriceCents, l.quantity]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      await releaseStock(lines);
      throw err;
    } finally {
      client.release();
    }

    // 4. charge
    let approved = false;
    let paymentError = false;
    try {
      const r = await post(config.paymentServiceUrl, '/internal/payments', { orderId, userId, amountCents: totalCents, cardNumber });
      approved = r.ok && r.data.payment && r.data.payment.status === 'APPROVED';
    } catch (err) {
      console.error('payment call failed', err.message);
      paymentError = true;
    }

    if (!approved) {
      await setStatus(orderId, 'PENDING', 'PAYMENT_FAILED');
      await releaseStock(lines);
      const order = await oneOrder(orderId);
      return res.status(paymentError ? 502 : 402).json({
        error: paymentError ? 'Payment service unavailable' : 'Payment was declined',
        order,
      });
    }

    await setStatus(orderId, 'PENDING', 'PAID');
    res.status(201).json({ order: await oneOrder(orderId) });
  });

  app.get('/api/orders', requireRole(), async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [req.user.id]);
    res.json({ items: await itemsFor(rows) });
  });

  app.get('/api/orders/:id', requireRole(), async (req, res) => {
    if (!isUuid(req.params.id)) return notFound(req, res);
    const order = await oneOrder(req.params.id);
    if (!order || (order.userId !== req.user.id && req.user.role !== 'admin')) return notFound(req, res);
    res.json({ order });
  });

  app.post('/api/orders/:id/cancel', requireRole(), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return notFound(req, res);
    const existing = await oneOrder(id);
    if (!existing || existing.userId !== req.user.id) return notFound(req, res);

    // atomically claim the cancellation so it cannot be done twice
    const claimed = await setStatus(id, 'PAID', 'CANCELLED');
    if (!claimed) return res.status(409).json({ error: `Orders in status ${existing.status} cannot be cancelled` });

    try {
      const r = await post(config.paymentServiceUrl, '/internal/payments/refund', { orderId: id });
      if (!r.ok) throw new Error(`payment-service ${r.status}`);
    } catch (err) {
      console.error('refund failed, reverting cancellation', err.message);
      await setStatus(id, 'CANCELLED', 'PAID');
      return res.status(502).json({ error: 'Refund failed, order was not cancelled' });
    }
    await releaseStock(existing.items);
    res.json({ order: await oneOrder(id) });
  });

  // ---- seller ----
  app.get('/api/seller/orders', requireRole('seller', 'admin'), async (req, res) => {
    const placeholders = VISIBLE_TO_SELLER.map((_, i) => `$${i + 2}`).join(',');
    const { rows } = await pool.query(
      `SELECT DISTINCT o.* FROM orders o JOIN order_items i ON i.order_id = o.id
       WHERE i.seller_id = $1 AND o.status IN (${placeholders}) ORDER BY o.created_at DESC LIMIT 100`,
      [req.user.id, ...VISIBLE_TO_SELLER]
    );
    res.json({ items: await itemsFor(rows, req.user.id) }); // sellers only see their own line items
  });

  async function advance(id, to) {
    const from = Object.keys(FULFILMENT_NEXT).find((k) => FULFILMENT_NEXT[k] === to);
    return setStatus(id, from, to);
  }

  app.patch('/api/seller/orders/:id/status', requireRole('seller', 'admin'), validate(statusSchema), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return notFound(req, res);
    const mine = await pool.query('SELECT 1 FROM order_items WHERE order_id = $1 AND seller_id = $2', [id, req.user.id]);
    if (!mine.rows.length) return notFound(req, res);
    if (!(await advance(id, req.valid.status))) return res.status(409).json({ error: 'Invalid status transition' });
    res.json({ order: await oneOrder(id, req.user.id) });
  });

  // ---- admin ----
  app.get('/api/admin/orders', requireRole('admin'), async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
    res.json({ items: await itemsFor(rows) });
  });

  app.patch('/api/admin/orders/:id/status', requireRole('admin'), validate(statusSchema), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return notFound(req, res);
    if (!(await oneOrder(id))) return notFound(req, res);
    if (!(await advance(id, req.valid.status))) return res.status(409).json({ error: 'Invalid status transition' });
    res.json({ order: await oneOrder(id) });
  });

  app.get('/api/admin/stats', requireRole('admin'), async (req, res) => {
    const { rows } = await pool.query('SELECT status, COUNT(*) AS count, COALESCE(SUM(total_cents), 0) AS total FROM orders GROUP BY status');
    const byStatus = {};
    let totalOrders = 0;
    let revenueCents = 0;
    for (const r of rows) {
      byStatus[r.status] = Number(r.count);
      totalOrders += Number(r.count);
      if (REVENUE_STATUSES.includes(r.status)) revenueCents += Number(r.total);
    }
    res.json({ totalOrders, revenueCents, byStatus });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
