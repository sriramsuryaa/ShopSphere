const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const { z } = require('zod');
const { internalOnly, requireRole, validate, notFound, errorHandler } = require('./middleware');

const chargeSchema = z.object({
  orderId: z.uuid(),
  userId: z.uuid(),
  amountCents: z.number().int().min(1),
  cardNumber: z.string().regex(/^\d{12,19}$/),
});
const refundSchema = z.object({ orderId: z.uuid() });

const toDto = (r) => ({
  id: r.id,
  orderId: r.order_id,
  userId: r.user_id,
  amountCents: r.amount_cents,
  status: r.status,
  cardLast4: r.card_last4,
  createdAt: r.created_at,
});

/**
 * MOCK payment gateway for the sample project:
 *  - any card is APPROVED, except card numbers ending in 0000 which are DECLINED
 *  - only the last 4 digits are ever stored; the full number is never persisted or logged
 */
function createApp({ pool, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  // the request body contains card data, so only log method/url/status
  app.use(morgan(':method :url :status - :response-time ms'));
  app.use(express.json({ limit: '10kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'payment-service' }));
  app.use(internalOnly(config.internalToken));

  // idempotent per order: retrying the same order returns the first result
  app.post('/internal/payments', validate(chargeSchema), async (req, res) => {
    const { orderId, userId, amountCents, cardNumber } = req.valid;
    const existing = await pool.query('SELECT * FROM payments WHERE order_id = $1', [orderId]);
    if (existing.rows[0]) return res.json({ payment: toDto(existing.rows[0]) });

    const status = cardNumber.endsWith('0000') ? 'DECLINED' : 'APPROVED';
    try {
      const { rows } = await pool.query(
        'INSERT INTO payments (id, order_id, user_id, amount_cents, status, card_last4) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
        [crypto.randomUUID(), orderId, userId, amountCents, status, cardNumber.slice(-4)]
      );
      res.status(201).json({ payment: toDto(rows[0]) });
    } catch (err) {
      if (err.code === '23505') {
        const again = await pool.query('SELECT * FROM payments WHERE order_id = $1', [orderId]);
        return res.json({ payment: toDto(again.rows[0]) });
      }
      throw err;
    }
  });

  app.post('/internal/payments/refund', validate(refundSchema), async (req, res) => {
    const { rows } = await pool.query(
      "UPDATE payments SET status = 'REFUNDED', updated_at = NOW() WHERE order_id = $1 AND status = 'APPROVED' RETURNING *",
      [req.valid.orderId]
    );
    if (!rows[0]) return res.status(409).json({ error: 'No approved payment to refund for this order' });
    res.json({ payment: toDto(rows[0]) });
  });

  app.get('/api/admin/payments', requireRole('admin'), async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM payments ORDER BY created_at DESC LIMIT 200');
    res.json({ items: rows.map(toDto) });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
