'use strict';

const express = require('express');

// Helpers de rango de día/mes en hora LOCAL del mostrador (la máquina
// corre en la misma zona del negocio). Devuelven límites ISO-UTC para
// comparar contra las columnas *_at almacenadas en UTC.
function localDayRange(dateStr) {
  const base = dateStr ? new Date(dateStr + 'T00:00:00') : new Date();
  const start = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const end = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}
function localMonthRange(d = new Date()) {
  const start = new Date(d.getFullYear(), d.getMonth(), 1);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

// Dashboard del día y del mes (AP9).
module.exports = function dashboardRouter(db) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const nowIso = new Date().toISOString();
    const day = localDayRange(req.query.date);
    const month = localMonthRange(req.query.date ? new Date(req.query.date + 'T00:00:00') : new Date());

    const ordersToday = db.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(pieces_count),0) AS pieces
       FROM orders WHERE archived = 0 AND received_at >= ? AND received_at < ?`
    ).get(day.start, day.end);

    const inProcess = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE archived=0 AND status='in_process'`).get().n;
    const ready = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE archived=0 AND status='ready'`).get().n;
    const overdue = db.prepare(
      `SELECT COUNT(*) AS n FROM orders WHERE archived=0 AND status != 'delivered'
       AND promised_at IS NOT NULL AND promised_at < ?`
    ).get(nowIso).n;

    const salesByMethod = db.prepare(
      `SELECT method, COALESCE(SUM(amount),0) AS total FROM payments
       WHERE paid_at >= ? AND paid_at < ? GROUP BY method`
    ).all(day.start, day.end);
    const salesToday = salesByMethod.reduce((s, r) => s + r.total, 0);

    const salesMonth = db.prepare(
      `SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE paid_at >= ? AND paid_at < ?`
    ).get(month.start, month.end).total;

    res.json({
      date: day.start.slice(0, 10),
      orders_today: ordersToday.n,
      pieces_today: ordersToday.pieces,
      pending: { in_process: inProcess, ready, overdue },
      sales_today: salesToday,
      sales_by_method: salesByMethod,
      sales_month: salesMonth,
    });
  });

  return router;
};
