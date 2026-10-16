const { Pool } = require('pg');
const { createApp } = require('./app');
const { waitForDb, migrate } = require('./db');

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}`);
  return v;
}

const config = {
  port: Number(process.env.PORT || 4003),
  internalToken: required('INTERNAL_TOKEN'),
  productServiceUrl: process.env.PRODUCT_SERVICE_URL || 'http://localhost:4002',
  paymentServiceUrl: process.env.PAYMENT_SERVICE_URL || 'http://localhost:4004',
};

async function main() {
  const pool = new Pool({ connectionString: required('DATABASE_URL'), max: 10 });
  await waitForDb(pool);
  await migrate(pool);

  const server = createApp({ pool, config }).listen(config.port, () => {
    console.log(`order-service listening on :${config.port}`);
  });

  const shutdown = () => {
    console.log('shutting down');
    server.close(async () => {
      await pool.end().catch(() => {});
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
