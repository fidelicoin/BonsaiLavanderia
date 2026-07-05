'use strict';

const express = require('express');
const { buildCortePdf } = require('../print/cortepdf');
const { readPreferences } = require('../storage/preferences');
const {
  DENOMS, sumDenoms, getOpenSession, computeLiveTotals, summarize, previousClosed,
} = require('../db/cashsessions');

// Corte de caja: abrir/cerrar turnos, movimientos de efectivo e historial (CO5/CO6).
module.exports = function cashSessionsRouter(db) {
  const router = express.Router();
  const now = () => new Date().toISOString();

  const MOVEMENT_TYPES = ['refund', 'withdrawal', 'deposit', 'expense'];

  function getMovements(sessionId) {
    return db.prepare(
      `SELECT m.*, o.folio AS order_folio
       FROM cash_movements m LEFT JOIN orders o ON o.id = m.order_id
       WHERE m.cash_session_id = ? ORDER BY m.id`
    ).all(sessionId);
  }

  // ---- GET /api/cash-sessions/current  (sesión abierta + corte anterior) ----
  router.get('/current', (req, res) => {
    const open = getOpenSession(db);
    if (!open) {
      const prev = db.prepare(`SELECT * FROM cash_sessions WHERE status='closed' ORDER BY id DESC LIMIT 1`).get();
      return res.json({ session: null, previous: prev ? summarize(db, prev) : null, denoms: DENOMS });
    }
    res.json({
      session: summarize(db, open),
      movements: getMovements(open.id),
      previous: previousClosed(db, open.id),
      denoms: DENOMS,
    });
  });

  // ---- GET /api/cash-sessions/analytics  (tendencias y comparativas) ----
  // Dinero por calendario = pagos por paid_at (en hora local). Los cortes son
  // por turno; los meses/años se agregan por fecha del pago, no por sesión.
  router.get('/analytics', (req, res) => {
    const sessions = db.prepare(
      `SELECT id, closed_at, total_cash AS cobrado, expected_cash AS expected,
              closing_cash_counted AS counted, difference, orders_received AS orders
       FROM cash_sessions WHERE status='closed' ORDER BY id DESC LIMIT 14`
    ).all().reverse();

    const payMap = {};
    for (const r of db.prepare(
      `SELECT strftime('%Y-%m', paid_at, 'localtime') AS k, SUM(amount) AS v FROM payments GROUP BY k`
    ).all()) payMap[r.k] = r.v;
    const ordMap = {};
    for (const r of db.prepare(
      `SELECT strftime('%Y-%m', received_at, 'localtime') AS k, COUNT(*) AS v
       FROM orders WHERE cancelled_at IS NULL AND archived = 0 GROUP BY k`
    ).all()) ordMap[r.k] = r.v;

    // Últimos 24 meses (hora local del equipo), rellenando huecos con cero.
    const monthly = [];
    const now = new Date();
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthly.push({ ym, cobrado: +((payMap[ym] || 0)).toFixed(2), orders: ordMap[ym] || 0 });
    }

    res.json({ sessions, monthly });
  });

  // ---- GET /api/cash-sessions  (historial de cortes cerrados) ----
  router.get('/', (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const rows = db.prepare(
      `SELECT * FROM cash_sessions WHERE status='closed' ORDER BY id DESC LIMIT ?`
    ).all(limit);
    res.json(rows.map(s => summarize(db, s)));
  });

  // ---- GET /api/cash-sessions/:id  (detalle) ----
  router.get('/:id', (req, res) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Corte no encontrado' });
    res.json({
      session: summarize(db, s),
      movements: getMovements(s.id),
      previous: previousClosed(db, s.id),
      denoms: DENOMS,
    });
  });

  // ---- POST /api/cash-sessions/open  (abrir caja) ----
  // body: { vendor, opening_denoms:{...}, notes }
  router.post('/open', (req, res) => {
    const b = req.body || {};
    const vendor = String(b.vendor || '').trim();
    if (!vendor) return res.status(400).json({ error: 'Indica el nombre del vendedor que abre la caja' });
    if (getOpenSession(db)) {
      return res.status(409).json({ error: 'Ya hay una caja abierta; ciérrala antes de abrir otra', code: 'ALREADY_OPEN' });
    }
    // Dinero al abrir: monto directo (nuevo) o, por compatibilidad, suma de denominaciones.
    const opening = b.opening_cash != null ? +(Number(b.opening_cash) || 0).toFixed(2) : sumDenoms(b.opening_denoms || {});
    const denomsJson = b.opening_denoms ? JSON.stringify(b.opening_denoms) : null;
    const ts = now();
    const info = db.prepare(
      `INSERT INTO cash_sessions (vendor, status, opened_at, opening_cash, opening_denoms, notes, created_at, updated_at)
       VALUES (?, 'open', ?, ?, ?, ?, ?, ?)`
    ).run(vendor, ts, opening, denomsJson, b.notes ?? null, ts, ts);
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ session: summarize(db, s), movements: [], previous: previousClosed(db, s.id), denoms: DENOMS });
  });

  // ---- POST /api/cash-sessions/:id/movements  (retiro/ingreso/gasto/devolución manual) ----
  // body: { type, amount, method, note, order_id }
  router.post('/:id/movements', (req, res) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Corte no encontrado' });
    if (s.status !== 'open') return res.status(409).json({ error: 'La caja ya está cerrada' });
    const b = req.body || {};
    const type = b.type;
    const amount = Number(b.amount);
    if (!MOVEMENT_TYPES.includes(type)) return res.status(400).json({ error: 'Tipo de movimiento inválido' });
    if (!(amount > 0)) return res.status(400).json({ error: 'El monto debe ser mayor a cero' });
    const method = b.method || 'cash';
    db.prepare(
      `INSERT INTO cash_movements (cash_session_id, type, amount, method, order_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(s.id, type, +amount.toFixed(2), method, b.order_id ?? null, b.note ?? null, now());
    res.status(201).json({ session: summarize(db, s), movements: getMovements(s.id), previous: previousClosed(db, s.id) });
  });

  // ---- POST /api/cash-sessions/:id/close  (cerrar caja, congela snapshot) ----
  // body: { closing_denoms:{...}, closing_notes }
  router.post('/:id/close', (req, res) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Corte no encontrado' });
    if (s.status !== 'open') return res.status(409).json({ error: 'La caja ya está cerrada' });

    const b = req.body || {};
    // Dinero actual contado: monto directo (nuevo) o suma de denominaciones (compatibilidad).
    const counted = b.closing_cash_counted != null ? +(Number(b.closing_cash_counted) || 0).toFixed(2) : sumDenoms(b.closing_denoms || {});
    const closingDenomsJson = b.closing_denoms ? JSON.stringify(b.closing_denoms) : null;
    const t = computeLiveTotals(db, s.id);
    const opening = s.opening_cash || 0;
    const expected = +(opening + t.income.cash + t.cash_in - t.cash_out).toFixed(2);
    const difference = +(counted - expected).toFixed(2);
    const ts = now();

    db.prepare(
      `UPDATE cash_sessions SET
         status='closed', closed_at=?, closing_cash_counted=?, closing_denoms=?,
         total_cash=?, total_card=?, total_transfer=?,
         total_refunds=?, total_withdrawals=?, total_deposits=?, total_expenses=?,
         expected_cash=?, difference=?,
         orders_received=?, pieces_received=?, pending_generated=?,
         closing_notes=?, updated_at=?
       WHERE id=?`
    ).run(
      ts, counted, closingDenomsJson,
      t.income.cash, t.income.card, t.income.transfer,
      t.movements.refund, t.movements.withdrawal, t.movements.deposit, t.movements.expense,
      expected, difference,
      t.orders_received, t.pieces_received, t.pending_generated,
      b.closing_notes ?? null, ts, s.id
    );
    const closed = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(s.id);
    res.json({ session: summarize(db, closed), movements: getMovements(s.id), previous: previousClosed(db, s.id) });
  });

  // ---- GET /api/cash-sessions/:id/ticket  (datos para el ticket de la miniprinter) ----
  // Misma forma que el PDF; el cliente decide si lo manda a ESC/POS o lo imprime.
  router.get('/:id/ticket', (req, res) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Corte no encontrado' });
    const prefs = readPreferences();
    res.json({
      business: { name: prefs.business_name, address: prefs.address, phone: prefs.phone, currency: prefs.currency_symbol },
      summary: summarize(db, s),
      movements: getMovements(s.id),
    });
  });

  // ---- GET /api/cash-sessions/:id/pdf  (PDF del corte) ----
  router.get('/:id/pdf', async (req, res) => {
    const s = db.prepare('SELECT * FROM cash_sessions WHERE id = ?').get(req.params.id);
    if (!s) return res.status(404).json({ error: 'Corte no encontrado' });
    const prefs = readPreferences();
    const payload = {
      business: { name: prefs.business_name, address: prefs.address, phone: prefs.phone, currency: prefs.currency_symbol },
      summary: summarize(db, s),
      movements: getMovements(s.id),
      denoms: DENOMS,
    };
    try {
      const pdf = await buildCortePdf(payload);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="corte-${s.id}.pdf"`);
      res.end(pdf);
    } catch (e) {
      res.status(500).json({ error: 'No se pudo generar el PDF', detail: String(e.message || e) });
    }
  });

  return router;
};
