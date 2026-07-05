'use strict';

const express = require('express');

function localDayRange(dateStr) {
  const base = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const end = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

// Corte de caja del día (CO4 / AP11). Lo que el dueño revisa al cerrar.
module.exports = function reportsRouter(db) {
  const router = express.Router();

  router.get('/cashcut', (req, res) => {
    const day = localDayRange(req.query.date);

    const received = db.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(pieces_count),0) AS pieces
       FROM orders WHERE archived=0 AND received_at >= ? AND received_at < ?`
    ).get(day.start, day.end);

    const delivered = db.prepare(
      `SELECT COUNT(*) AS n FROM orders WHERE delivered_at >= ? AND delivered_at < ?`
    ).get(day.start, day.end).n;

    const byMethod = db.prepare(
      `SELECT method, COUNT(*) AS count, COALESCE(SUM(amount),0) AS total
       FROM payments WHERE paid_at >= ? AND paid_at < ? GROUP BY method`
    ).all(day.start, day.end);
    const income = byMethod.reduce((s, r) => s + r.total, 0);

    // Saldos pendientes generados por órdenes recibidas hoy.
    const pending = db.prepare(
      `SELECT COALESCE(SUM(balance),0) AS total, COUNT(*) AS n
       FROM orders WHERE archived=0 AND received_at >= ? AND received_at < ? AND balance > 0`
    ).get(day.start, day.end);

    res.json({
      date: day.start.slice(0, 10),
      orders_received: received.n,
      pieces_received: received.pieces,
      orders_delivered: delivered,
      income_by_method: byMethod,
      income_total: income,
      pending_balance: pending.total,
      pending_orders: pending.n,
    });
  });

  return router;
};
