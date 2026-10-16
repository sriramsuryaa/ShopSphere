const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDb(pool, attempts = 30) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`waiting for database (${i}/${attempts}): ${err.message}`);
      await sleep(2000);
    }
  }
  throw new Error('database not reachable');
}

async function migrate(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL,
      status VARCHAR(20) NOT NULL,
      total_cents INTEGER NOT NULL,
      shipping_address TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  // product name / price are snapshotted so history survives product edits or deletes
  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id UUID PRIMARY KEY,
      order_id UUID NOT NULL REFERENCES orders(id),
      product_id UUID NOT NULL,
      seller_id UUID NOT NULL,
      name VARCHAR(150) NOT NULL,
      unit_price_cents INTEGER NOT NULL,
      quantity INTEGER NOT NULL
    )`);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_orders_user ON orders (user_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_items_order ON order_items (order_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_items_seller ON order_items (seller_id)');
}

module.exports = { waitForDb, migrate };
