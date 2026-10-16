const crypto = require('node:crypto');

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
    CREATE TABLE IF NOT EXISTS products (
      id UUID PRIMARY KEY,
      seller_id UUID NOT NULL,
      name VARCHAR(150) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_cents INTEGER NOT NULL CHECK (price_cents > 0),
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      category VARCHAR(50) NOT NULL DEFAULT 'general',
      image_url VARCHAR(500) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_products_seller ON products (seller_id)');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_products_category ON products (category)');
}

// Must match the demo seller created by auth-service
const DEMO_SELLER_ID = '00000000-0000-4000-8000-000000000002';

const SAMPLE_PRODUCTS = [
  ['Wireless Headphones', 'Over-ear Bluetooth headphones with 30h battery.', 5999, 40, 'Electronics'],
  ['Smart Watch', 'Fitness tracking, heart-rate monitor and notifications.', 8999, 25, 'Electronics'],
  ['USB-C Fast Charger', '65W GaN charger for laptops and phones.', 2999, 100, 'Electronics'],
  ['Mechanical Keyboard', 'Hot-swappable keys with RGB backlight.', 7499, 30, 'Electronics'],
  ['Clean Code', 'A handbook of agile software craftsmanship.', 3499, 60, 'Books'],
  ['The Pragmatic Programmer', 'Your journey to mastery, 20th anniversary edition.', 4299, 45, 'Books'],
  ['Ceramic Coffee Mug', 'Dishwasher-safe 350ml mug.', 999, 200, 'Home'],
  ['LED Desk Lamp', 'Dimmable lamp with USB charging port.', 2499, 50, 'Home'],
  ['Running Shoes', 'Lightweight breathable shoes for daily runs.', 6999, 35, 'Fashion'],
  ['Cotton T-Shirt', 'Classic fit 100% cotton tee.', 1599, 150, 'Fashion'],
];

async function seed(pool, config) {
  if (!config.seedDemoData) return;
  const { rows } = await pool.query('SELECT COUNT(*) AS count FROM products');
  if (Number(rows[0].count) > 0) return;
  for (const [name, description, priceCents, stock, category] of SAMPLE_PRODUCTS) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await pool.query(
      'INSERT INTO products (id, seller_id, name, description, price_cents, stock, category, image_url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [crypto.randomUUID(), DEMO_SELLER_ID, name, description, priceCents, stock, category, `https://picsum.photos/seed/${slug}/600/400`]
    );
  }
  console.log(`seeded ${SAMPLE_PRODUCTS.length} sample products`);
}

module.exports = { waitForDb, migrate, seed };
