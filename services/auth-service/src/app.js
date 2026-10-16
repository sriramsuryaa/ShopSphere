const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { internalOnly, requireRole, validate, isUuid, notFound, errorHandler } = require('./middleware');

const PORTALS = ['store', 'seller', 'admin'];
// Which roles may sign in to which portal
const PORTAL_ROLES = { store: ['customer', 'seller', 'admin'], seller: ['seller'], admin: ['admin'] };

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_SECONDS = 15 * 60;
const SESSION_INDEX_TTL = 7 * 24 * 3600;

// Used to keep login timing similar for unknown emails
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a digit');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password,
  role: z.enum(['customer', 'seller']).default('customer'),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(72),
});
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: password,
});
const activeSchema = z.object({ active: z.boolean() });

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

function createApp({ pool, redis, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(morgan(':method :url :status - :response-time ms'));
  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-service' }));
  app.use(internalOnly(config.internalToken));

  const portalOf = (req) => (PORTALS.includes(req.get('x-portal')) ? req.get('x-portal') : 'store');
  const cookieName = (portal) => `sid_${portal}`;

  async function createSession(res, user, portal) {
    const sid = crypto.randomBytes(32).toString('base64url'); // new id on every login (no session fixation)
    const key = `sess:${sid}`;
    const indexKey = `user_sessions:${user.id}`;
    await redis
      .multi()
      .set(key, JSON.stringify({ userId: user.id, email: user.email, name: user.name, role: user.role, portal }), 'EX', config.sessionTtlSeconds)
      .sadd(indexKey, key)
      .expire(indexKey, SESSION_INDEX_TTL)
      .exec();
    res.cookie(cookieName(portal), sid, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: config.sessionTtlSeconds * 1000,
      path: '/',
    });
  }

  async function revokeAllSessions(userId) {
    const indexKey = `user_sessions:${userId}`;
    const keys = await redis.smembers(indexKey);
    if (keys.length) await redis.del(...keys);
    await redis.del(indexKey);
  }

  // ---------- auth ----------
  app.post('/api/auth/register', validate(registerSchema), async (req, res) => {
    const { name, email, password: pwd, role } = req.valid;
    const exists = await pool.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (exists.rows.length) return res.status(409).json({ error: 'Email already registered' });
    const hash = await bcrypt.hash(pwd, 10);
    try {
      const { rows } = await pool.query(
        'INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role',
        [crypto.randomUUID(), name, email, hash, role]
      );
      res.status(201).json({ user: rows[0] });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
      throw err;
    }
  });

  app.post('/api/auth/login', validate(loginSchema), async (req, res) => {
    const { email, password: pwd } = req.valid;
    const portal = portalOf(req);
    const failKey = `login_fail:${email}`;

    const fails = Number((await redis.get(failKey)) || 0);
    if (fails >= MAX_FAILED_LOGINS) {
      return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    const user = rows[0];
    const ok = await bcrypt.compare(pwd, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) {
      await redis.multi().incr(failKey).expire(failKey, LOCKOUT_SECONDS).exec();
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (!user.active) return res.status(403).json({ error: 'Account is disabled' });
    if (!PORTAL_ROLES[portal].includes(user.role)) {
      return res.status(403).json({ error: 'This account cannot sign in here' });
    }

    await redis.del(failKey);
    await createSession(res, user, portal);
    res.json({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const portal = portalOf(req);
    const sid = req.cookies[cookieName(portal)];
    if (typeof sid === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(sid)) {
      const key = `sess:${sid}`;
      const raw = await redis.get(key);
      if (raw) {
        const { userId } = JSON.parse(raw);
        await redis.srem(`user_sessions:${userId}`, key);
      }
      await redis.del(key);
    }
    res.clearCookie(cookieName(portal), { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireRole(), async (req, res) => {
    const { rows } = await pool.query('SELECT id, name, email, role, active FROM users WHERE id = $1', [req.user.id]);
    if (!rows[0] || !rows[0].active) return res.status(401).json({ error: 'Authentication required' });
    res.json({ user: publicUser(rows[0]) });
  });

  app.post('/api/auth/change-password', requireRole(), validate(changePasswordSchema), async (req, res) => {
    const { currentPassword, newPassword } = req.valid;
    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    await revokeAllSessions(req.user.id); // force re-login everywhere
    res.clearCookie(cookieName(portalOf(req)), { path: '/' });
    res.json({ ok: true });
  });

  // ---------- admin: user management ----------
  app.get('/api/admin/users', requireRole('admin'), async (req, res) => {
    const { rows } = await pool.query('SELECT id, name, email, role, active, created_at FROM users ORDER BY created_at DESC');
    res.json({ items: rows });
  });

  app.patch('/api/admin/users/:id', requireRole('admin'), validate(activeSchema), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return notFound(req, res);
    if (id === req.user.id) return res.status(400).json({ error: 'You cannot change your own status' });
    const { rows } = await pool.query(
      'UPDATE users SET active = $1 WHERE id = $2 RETURNING id, name, email, role, active, created_at',
      [req.valid.active, id]
    );
    if (!rows[0]) return notFound(req, res);
    if (!rows[0].active) await revokeAllSessions(id); // kick the user out immediately
    res.json({ user: rows[0] });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
