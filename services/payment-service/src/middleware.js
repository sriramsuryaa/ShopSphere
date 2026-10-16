const crypto = require('node:crypto');

/** Reject any request that did not come through the gateway / another internal service. */
function internalOnly(token) {
  const expected = Buffer.from(token);
  return (req, res, next) => {
    const got = Buffer.from(String(req.get('x-internal-token') || ''));
    if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    next();
  };
}

/** Identity injected by the gateway after it validated the session. */
function currentUser(req) {
  const id = req.get('x-user-id');
  if (!id) return null;
  return { id, role: req.get('x-user-role'), email: req.get('x-user-email') };
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    if (roles.length && !roles.includes(user.role)) return res.status(403).json({ error: 'Forbidden' });
    req.user = user;
    next();
  };
}

/** Validates req[source] with a zod schema; parsed data is exposed as req.valid. */
function validate(schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return res.status(400).json({
        error: 'Validation failed',
        details: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    req.valid = result.data;
    next();
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return;
  const status = err.status || err.statusCode;
  if (status && status >= 400 && status < 500) {
    return res.status(status).json({ error: status === 413 ? 'Payload too large' : 'Bad request' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}

module.exports = { internalOnly, currentUser, requireRole, validate, isUuid, notFound, errorHandler };
