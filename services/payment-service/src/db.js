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
    CREATE TABLE IF NOT EXISTS payments (
      id UUID PRIMARY KEY,
      order_id UUID NOT NULL UNIQUE,
      user_id UUID NOT NULL,
      amount_cents INTEGER NOT NULL,
      status VARCHAR(20) NOT NULL,
      card_last4 VARCHAR(4) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

module.exports = { waitForDb, migrate };
