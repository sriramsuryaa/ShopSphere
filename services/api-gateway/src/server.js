const Redis = require('ioredis');
const { createApp } = require('./app');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}`);
  return v;
}

const config = {
  port: Number(process.env.PORT || 8080),
  internalToken: required('INTERNAL_TOKEN'),
  sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 3600),
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  services: {
    auth: process.env.AUTH_SERVICE_URL || 'http://localhost:4001',
    product: process.env.PRODUCT_SERVICE_URL || 'http://localhost:4002',
    order: process.env.ORDER_SERVICE_URL || 'http://localhost:4003',
    payment: process.env.PAYMENT_SERVICE_URL || 'http://localhost:4004',
  },
};

const redis = new Redis(required('REDIS_URL'));
redis.on('error', (err) => console.error('redis error:', err.message));

const server = createApp({ redis, config }).listen(config.port, () => {
  console.log(`api-gateway listening on :${config.port}`);
});

function shutdown() {
  console.log('shutting down');
  server.close(() => redis.quit().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
