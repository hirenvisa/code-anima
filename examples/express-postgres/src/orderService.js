const { pool } = require('./db');
const redis = require('./redis');

async function createOrder(userId, items) {
  let prices = await redis.get('prices');
  if (!prices) {
    const rows = await pool.query('SELECT sku, price FROM products');
    prices = JSON.stringify(rows.rows);
    await redis.setEx('prices', 60, prices);
  }
  const total = sum(items, JSON.parse(prices));
  const result = await pool.query(
    'INSERT INTO orders (user_id, total) VALUES ($1, $2) RETURNING *',
    [userId, total],
  );
  return result.rows[0];
}

function sum(items, prices) {
  return items.reduce((n, i) => n + i.qty * prices.find((p) => p.sku === i.sku).price, 0);
}

module.exports = { createOrder };
