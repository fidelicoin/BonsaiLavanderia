'use strict';

const express = require('express');

// Búsqueda rápida por folio / nombre / teléfono (AP8).
// Alimenta la barra de Consulta rápida y el fallback de la Salida.
module.exports = function searchRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const q = (req.query.q || '').trim();
    if (!q) return res.json({ orders: [], customers: [] });
    const like = `%${q}%`;

    const orders = db.prepare(
      `SELECT o.id, o.folio, o.status, o.total, o.balance, o.promised_at, o.received_at,
              c.name AS customer_name, c.phone AS customer_phone
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.archived = 0 AND (o.folio = @q OR o.folio LIKE @like OR c.name LIKE @like OR c.phone LIKE @like)
       ORDER BY o.received_at DESC LIMIT 25`
    ).all({ q, like });

    const customers = db.prepare(
      `SELECT id, name, phone FROM customers
       WHERE archived = 0 AND (name LIKE @like OR phone LIKE @like)
       ORDER BY name LIMIT 15`
    ).all({ like });

    res.json({ orders, customers });
  });

  return router;
};
