'use strict';

const express = require('express');

// Clientes CRUD + búsqueda (AP2 / SC2).
module.exports = function customersRouter(db) {
  const router = express.Router();
  const now = () => new Date().toISOString();

  // GET /api/customers?search=&include_archived=
  router.get('/', (req, res) => {
    const { search = '', include_archived } = req.query;
    const clauses = [];
    const params = {};
    if (!include_archived) clauses.push('archived = 0');
    if (search) {
      clauses.push('(name LIKE @q OR phone LIKE @q)');
      params.q = `%${search}%`;
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders_count,
              (SELECT MAX(o.received_at) FROM orders o WHERE o.customer_id = c.id) AS last_visit
       FROM customers c ${where} ORDER BY name LIMIT 500`
    ).all(params);
    res.json(rows);
  });

  // GET /api/customers/:id  (con historial de órdenes)
  router.get('/:id', (req, res) => {
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!customer) return res.status(404).json({ error: 'Cliente no encontrado' });
    const orders = db.prepare(
      `SELECT id, folio, received_at, promised_at, status, total, balance
       FROM orders WHERE customer_id = ? ORDER BY received_at DESC`
    ).all(req.params.id);
    res.json({ ...customer, orders });
  });

  // POST /api/customers  -> devuelve el id (para enlazar al alta de orden)
  router.post('/', (req, res) => {
    const { name, phone = null, notes = null } = req.body || {};
    if (!name || !name.trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });
    const ts = now();
    const info = db.prepare(
      `INSERT INTO customers (name, phone, notes, archived, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`
    ).run(name.trim(), phone, notes, ts, ts);
    res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid));
  });

  // PATCH /api/customers/:id
  router.patch('/:id', (req, res) => {
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Cliente no encontrado' });
    const { name = existing.name, phone = existing.phone, notes = existing.notes } = req.body || {};
    db.prepare(
      `UPDATE customers SET name = ?, phone = ?, notes = ?, updated_at = ? WHERE id = ?`
    ).run(name, phone, notes, now(), req.params.id);
    res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id));
  });

  // DELETE /api/customers/:id  (soft delete, preserva historial)
  router.delete('/:id', (req, res) => {
    db.prepare('UPDATE customers SET archived = 1, updated_at = ? WHERE id = ?')
      .run(now(), req.params.id);
    res.json({ ok: true });
  });

  return router;
};
