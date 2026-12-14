const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const { createProxyMiddleware } = require('http-proxy-middleware');

const PORTALS = ['store', 'seller', 'admin'];
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const IDENTITY_HEADERS = ['x-user-id', 'x-user-role', 'x-user-email', 'x-internal-token'];

/**
 * Gateway = the only public backend entrypoint.
 *  - validates the session cookie against Redis
 *  - enforces coarse role rules per route
 *  - injects trusted identity headers + internal token for downstream services
 */
function createApp({ redis, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(morgan(':method :url :status :res[content-length] - :response-time ms'));
  app.use(cookieParser());

  const corsOrigins = new Set(config.corsOrigins || []);
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    const isAllowedOrigin = origin && corsOrigins.has(origin);

    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.vary('Origin');
    }

    const isPreflight = req.method === 'OPTIONS' && req.get('Access-Control-Request-Method');
    if (!isPreflight) return next();
    if (!isAllowedOrigin) return res.sendStatus(403);

    res.vary('Access-Control-Request-Method');
    res.vary('Access-Control-Request-Headers');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
    const requestedHeaders = req.get('Access-Control-Request-Headers');
    if (requestedHeaders) res.setHeader('Access-Control-Allow-Headers', requestedHeaders);
    return res.sendStatus(204);
  });

  // ---- health ----
  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'api-gateway' }));
  app.get('/ready', async (req, res) => {
    try {
      await redis.ping();
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'not ready' });
    }
  });

  // ---- rate limiting ----
  const globalLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests, slow down' },
  });
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: (req) => req.method !== 'POST',
    message: { error: 'Too many attempts, try again later' },
  });
  app.use('/api', globalLimiter);
  app.use(['/api/auth/login', '/api/auth/register'], authLimiter);

  // ---- CSRF guard: state-changing calls must carry a custom header (browsers block this cross-site) ----
  app.use('/api', (req, res, next) => {
    if (SAFE_METHODS.includes(req.method)) return next();
    if (req.get('x-requested-with') !== 'XMLHttpRequest') {
      return res.status(403).json({ error: 'Missing X-Requested-With header' });
    }
    next();
  });

  // ---- session + access control ----
  app.use(async (req, res, next) => {
    if (!req.path.startsWith('/api')) return next();

    // never trust identity headers coming from outside
    for (const h of IDENTITY_HEADERS) delete req.headers[h];
    const portal = PORTALS.includes(req.get('x-portal')) ? req.get('x-portal') : 'store';
    req.headers['x-portal'] = portal;
    req.headers['x-internal-token'] = config.internalToken;

    let session = null;
    const sid = req.cookies[`sid_${portal}`];
    if (typeof sid === 'string' && /^[A-Za-z0-9_-]{20,128}$/.test(sid)) {
      try {
        const key = `sess:${sid}`;
        const raw = await redis.get(key);
        if (raw) {
          session = JSON.parse(raw);
          redis.expire(key, config.sessionTtlSeconds).catch(() => {}); // sliding expiration
        }
      } catch (err) {
        console.error('session lookup failed', err.message);
        return res.status(503).json({ error: 'Session store unavailable' });
      }
    }

    if (session) {
      req.headers['x-user-id'] = session.userId;
      req.headers['x-user-role'] = session.role;
      req.headers['x-user-email'] = session.email;
    }

    const decision = authorize(req, session);
    if (decision === 401) return res.status(401).json({ error: 'Authentication required' });
    if (decision === 403) return res.status(403).json({ error: 'Forbidden' });
    next();
  });

  // ---- routing table ----
  const routes = [
    [['/api/auth', '/api/admin/users'], config.services.auth],
    [['/api/products', '/api/seller/products'], config.services.product],
    [['/api/orders', '/api/seller/orders', '/api/admin/orders', '/api/admin/stats'], config.services.order],
    [['/api/admin/payments'], config.services.payment],
  ];
  for (const [pathFilter, target] of routes) {
    app.use(
      createProxyMiddleware({
        target,
        pathFilter,
        changeOrigin: true,
        proxyTimeout: 15000,
        on: {
          error: (err, req, res) => {
            console.error('proxy error', err.code || err.message);
            if (res && typeof res.writeHead === 'function' && !res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Upstream service unavailable' }));
            }
          },
        },
      })
    );
  }

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return;
    console.error(err);
    res.status(500).json({ error: 'Internal error' });
  });

  return app;
}

/** returns true when allowed, or 401 / 403 */
function authorize(req, session) {
  const path = req.path;
  const isRead = req.method === 'GET' || req.method === 'HEAD';

  const isPublic =
    (req.method === 'POST' && ['/api/auth/register', '/api/auth/login', '/api/auth/logout'].includes(path)) ||
    (isRead && (path === '/api/products' || path.startsWith('/api/products/')));
  if (isPublic) return true;

  if (!session) return 401;
  const role = session.role;

  if (path.startsWith('/api/admin/')) return role === 'admin' ? true : 403;
  if (path.startsWith('/api/seller/')) return role === 'seller' || role === 'admin' ? true : 403;
  if (path.startsWith('/api/products') && !isRead) return role === 'seller' || role === 'admin' ? true : 403;
  return true;
}

module.exports = { createApp, authorize };
