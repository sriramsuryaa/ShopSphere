const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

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
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(100) NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'customer',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

// Fixed ids so other services can reference the demo seller when seeding sample products.
const DEMO_SELLER_ID = '00000000-0000-4000-8000-000000000002';
const DEMO_CUSTOMER_ID = '00000000-0000-4000-8000-000000000003';

async function ensureUser(pool, { id, name, email, password, role }) {
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
  if (existing.rows.length) return;
  const hash = await bcrypt.hash(password, 10);
  await pool.query('INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)', [
    id || crypto.randomUUID(),
    name,
    email.toLowerCase(),
    hash,
    role,
  ]);
  console.log(`seeded ${role} user ${email}`);
}

async function seed(pool, config) {
  if (config.adminEmail && config.adminPassword) {
    await ensureUser(pool, { name: 'Administrator', email: config.adminEmail, password: config.adminPassword, role: 'admin' });
  }
  if (config.seedDemoData) {
    await ensureUser(pool, { id: DEMO_SELLER_ID, name: 'Demo Seller', email: 'seller@example.com', password: config.demoPassword, role: 'seller' });
    await ensureUser(pool, { id: DEMO_CUSTOMER_ID, name: 'Demo Customer', email: 'customer@example.com', password: config.demoPassword, role: 'customer' });
  }
}

module.exports = { waitForDb, migrate, seed };
