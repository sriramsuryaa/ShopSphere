const { Pool } = require('pg');
const Redis = require('ioredis');
const { createApp } = require('./app');
const { waitForDb, migrate, seed } = require('./db');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}`);
  return v;
}

const config = {
  port: Number(process.env.PORT || 4001),
  internalToken: required('INTERNAL_TOKEN'),
  sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 3600),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  adminEmail: process.env.ADMIN_EMAIL,
  adminPassword: process.env.ADMIN_PASSWORD,
  seedDemoData: process.env.SEED_DEMO_DATA === 'true',
  demoPassword: process.env.DEMO_PASSWORD || 'Demo@12345',
};

async function main() {
  const pool = new Pool({ connectionString: required('DATABASE_URL'), max: 10 });
  const redis = new Redis(required('REDIS_URL'));
  redis.on('error', (err) => console.error('redis error:', err.message));

  await waitForDb(pool);
  await migrate(pool);
  await seed(pool, config);

  const server = createApp({ pool, redis, config }).listen(config.port, () => {
    console.log(`auth-service listening on :${config.port}`);
  });

  const shutdown = () => {
    console.log('shutting down');
    server.close(async () => {
      await Promise.allSettled([pool.end(), redis.quit()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
