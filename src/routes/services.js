'use strict';

const express = require('express');
const { seedServices } = require('../db/seed');

// Catálogo de productos/servicios con precio (AP3 / SC3).
module.exports = function servicesRouter(db) {
  const router = express.Router();
  const now = () => new Date().toISOString();
  const VALID_MODES = ['por_kilo', 'por_pieza', 'por_servicio'];

  // GET /api/services?active=1
  //   Cada servicio incluye `sold30`: nº de veces vendido en los últimos 30 días
  //   (líneas de pedidos no cancelados ni archivados). Sirve para ordenar el
  //   selector de "Recibir ropa" por lo más vendido. No altera el orden base.
  router.get('/', (req, res) => {
    const onlyActive = req.query.active === '1';
    const where = onlyActive ? 'WHERE s.active = 1' : '';
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    res.json(db.prepare(
      `SELECT s.*, COALESCE(v.sold, 0) AS sold30
       FROM services s
       LEFT JOIN (
         SELECT oi.service_id AS sid, COUNT(*) AS sold
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.received_at >= @since AND o.archived = 0 AND o.cancelled_at IS NULL
         GROUP BY oi.service_id
       ) v ON v.sid = s.id
       ${where}
       ORDER BY s.order_index, s.name`
    ).all({ since }));
  });

  // POST /api/services
  router.post('/', (req, res) => {
    const { name, kind = 'lavado', pricing_mode = 'por_kilo', unit_price = 0, default_qty = 0, order_index = 0 } = req.body || {};
    if (!name || !name.trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });
    if (!VALID_MODES.includes(pricing_mode)) return res.status(400).json({ error: 'Modo de precio inválido' });
    const ts = now();
    const info = db.prepare(
      `INSERT INTO services (name, kind, pricing_mode, unit_price, default_qty, active, order_index, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
    ).run(name.trim(), kind, pricing_mode, Number(unit_price) || 0, Math.max(0, Number(default_qty) || 0), order_index, ts, ts);
    res.status(201).json(db.prepare('SELECT * FROM services WHERE id = ?').get(info.lastInsertRowid));
  });

  // PATCH /api/services/:id
  router.patch('/:id', (req, res) => {
    const s = db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Servicio no encontrado' });
    const b = req.body || {};
    if (b.pricing_mode && !VALID_MODES.includes(b.pricing_mode)) {
      return res.status(400).json({ error: 'Modo de precio inválido' });
    }
    db.prepare(
      `UPDATE services SET name=?, kind=?, pricing_mode=?, unit_price=?, default_qty=?, active=?, order_index=?, updated_at=?
       WHERE id=?`
    ).run(
      b.name ?? s.name, b.kind ?? s.kind, b.pricing_mode ?? s.pricing_mode,
      b.unit_price ?? s.unit_price, b.default_qty ?? s.default_qty, b.active ?? s.active, b.order_index ?? s.order_index,
      now(), req.params.id
    );
    res.json(db.prepare('SELECT * FROM services WHERE id = ?').get(req.params.id));
  });

  // DELETE /api/services/:id  (baja lógica: active = 0)
  router.delete('/:id', (req, res) => {
    db.prepare('UPDATE services SET active = 0, updated_at = ? WHERE id = ?').run(now(), req.params.id);
    res.json({ ok: true });
  });

  // POST /api/services/seed  (reseembra los tipos base, idempotente)
  router.post('/seed', (req, res) => {
    const force = req.body && req.body.force === true;
    res.json(seedServices(db, { force }));
  });

  return router;
};
