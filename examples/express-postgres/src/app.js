const express = require('express');
const { requireAuth } = require('./auth');
const { createOrder } = require('./orderService');

const app = express();
app.use(express.json());

app.post('/api/orders', requireAuth, async (req, res) => {
  if (!req.body.items?.length) {
    return res.status(400).json({ error: 'items required' });
  }
  const order = await createOrder(req.user.id, req.body.items);
  res.status(201).json(order);
});

app.listen(3000);
