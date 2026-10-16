const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const { z } = require('zod');
const { internalOnly, requireRole, validate, isUuid, notFound, errorHandler } = require('./middleware');

const productSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).default(''),
  priceCents: z.number().int().min(1).max(100000000),
  stock: z.number().int().min(0).max(1000000),
  category: z.string().trim().min(1).max(50).default('general'),
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Must be an http(s) URL')
    .default(''),
});

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const itemsSchema = z.object({
  items: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(100) }))
    .min(1)
    .max(50),
});
const batchSchema = z.object({ ids: z.array(z.uuid()).min(1).max(50) });

const toDto = (r) => ({
  id: r.id,
  sellerId: r.seller_id,
  name: r.name,
  description: r.description,
  priceCents: r.price_cents,
  stock: r.stock,
  category: r.category,
  imageUrl: r.image_url,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function createApp({ pool, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(morgan(':method :url :status - :response-time ms'));
  app.use(express.json({ limit: '50kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'product-service' }));
  app.use(internalOnly(config.internalToken));

  // ---------- public catalog (gateway allows GET without a session) ----------
  app.get('/api/products', validate(listQuerySchema, 'query'), async (req, res) => {
    const { q, category, page, limit } = req.valid;
    const where = [];
    const params = [];
    if (q) {
      params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
      where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }
    if (category) {
      params.push(category);
      where.push(`category = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await pool.query(`SELECT COUNT(*) AS count FROM products ${whereSql}`, params);
    const { rows } = await pool.query(
      `SELECT * FROM products ${whereSql} ORDER BY created_at DESC, id LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    );
    res.json({ items: rows.map(toDto), total: Number(total.rows[0].count), page, limit });
  });

  app.get('/api/products/categories', async (req, res) => {
    const { rows } = await pool.query('SELECT DISTINCT category FROM products ORDER BY category');
    res.json({ items: rows.map((r) => r.category) });
  });

  app.get('/api/products/:id', async (req, res) => {
    if (!isUuid(req.params.id)) return notFound(req, res);
    const { rows } = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
    if (!rows[0]) return notFound(req, res);
    res.json({ product: toDto(rows[0]) });
  });

  // ---------- seller / admin management ----------
  app.get('/api/seller/products', requireRole('seller', 'admin'), async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM products WHERE seller_id = $1 ORDER BY created_at DESC', [req.user.id]);
    res.json({ items: rows.map(toDto) });
  });

  app.post('/api/products', requireRole('seller', 'admin'), validate(productSchema), async (req, res) => {
    const p = req.valid;
    const { rows } = await pool.query(
      `INSERT INTO products (id, seller_id, name, description, price_cents, stock, category, image_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [crypto.randomUUID(), req.user.id, p.name, p.description, p.priceCents, p.stock, p.category, p.imageUrl]
    );
    res.status(201).json({ product: toDto(rows[0]) });
  });

  // loads the product and checks ownership (admins can manage everything)
  async function loadOwned(req, res) {
    if (!isUuid(req.params.id)) return notFound(req, res), null;
    const { rows } = await pool.query('SELECT * FROM products WHERE id = $1', [req.params.id]);
    if (!rows[0]) return notFound(req, res), null;
    if (req.user.role !== 'admin' && rows[0].seller_id !== req.user.id) {
      res.status(403).json({ error: 'You can only manage your own products' });
      return null;
    }
    return rows[0];
  }

  app.put('/api/products/:id', requireRole('seller', 'admin'), validate(productSchema), async (req, res) => {
    const existing = await loadOwned(req, res);
    if (!existing) return;
    const p = req.valid;
    const { rows } = await pool.query(
      `UPDATE products SET name=$1, description=$2, price_cents=$3, stock=$4, category=$5, image_url=$6, updated_at=NOW()
       WHERE id=$7 RETURNING *`,
      [p.name, p.description, p.priceCents, p.stock, p.category, p.imageUrl, existing.id]
    );
    res.json({ product: toDto(rows[0]) });
  });

  app.delete('/api/products/:id', requireRole('seller', 'admin'), async (req, res) => {
    const existing = await loadOwned(req, res);
    if (!existing) return;
    await pool.query('DELETE FROM products WHERE id = $1', [existing.id]);
    res.status(204).end();
  });

  // ---------- internal (service-to-service only, not routed by the gateway) ----------
  app.post('/internal/products/batch', validate(batchSchema), async (req, res) => {
    const ids = req.valid.ids;
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
    const { rows } = await pool.query(`SELECT * FROM products WHERE id IN (${placeholders})`, ids);
    res.json({ items: rows.map(toDto) });
  });

  // all-or-nothing stock reservation
  app.post('/internal/products/reserve', validate(itemsSchema), async (req, res) => {
    const items = [...req.valid.items].sort((a, b) => a.productId.localeCompare(b.productId)); // stable lock order
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const item of items) {
        const r = await client.query('UPDATE products SET stock = stock - $2::int WHERE id = $1 AND stock >= $2::int', [item.productId, item.quantity]);
        if (r.rowCount === 0) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'Insufficient stock or product not found', productId: item.productId });
        }
      }
      await client.query('COMMIT');
      res.json({ reserved: true });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  app.post('/internal/products/release', validate(itemsSchema), async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const item of req.valid.items) {
        await client.query('UPDATE products SET stock = stock + $2::int WHERE id = $1', [item.productId, item.quantity]);
      }
      await client.query('COMMIT');
      res.json({ released: true });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
