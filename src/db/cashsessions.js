'use strict';

// Lógica compartida del corte de caja (CO5/CO6).
//  - El efectivo físico de la caja solo lo mueven los pagos/movimientos en EFECTIVO.
//  - Tarjeta y transferencia cuentan como venta del turno, pero NO tocan el cajón.
//  - Efectivo esperado = fondo + entradas en efvo − salidas en efvo.

// Denominaciones del cajón. 'b' = billete, 'c' = moneda. El $20 existe como
// billete y como moneda, por eso van en filas separadas con el mismo valor.
const DENOMS = [
  { key: 'b1000', value: 1000, kind: 'billete' },
  { key: 'b500',  value: 500,  kind: 'billete' },
  { key: 'b200',  value: 200,  kind: 'billete' },
  { key: 'b100',  value: 100,  kind: 'billete' },
  { key: 'b50',   value: 50,   kind: 'billete' },
  { key: 'b20',   value: 20,   kind: 'billete' },
  { key: 'c20',   value: 20,   kind: 'moneda' },
  { key: 'c10',   value: 10,   kind: 'moneda' },
  { key: 'c5',    value: 5,    kind: 'moneda' },
  { key: 'c2',    value: 2,    kind: 'moneda' },
  { key: 'c1',    value: 1,    kind: 'moneda' },
  { key: 'c05',   value: 0.5,  kind: 'moneda' },
];

// Suma autoritativa del lado del servidor (no confiamos en el total del cliente).
function sumDenoms(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  let total = 0;
  for (const d of DENOMS) total += (Number(obj[d.key]) || 0) * d.value;
  return +total.toFixed(2);
}

function parseDenoms(json) {
  if (!json) return {};
  try { return typeof json === 'string' ? JSON.parse(json) : json; } catch { return {}; }
}

// La sesión abierta (a lo más una a la vez).
function getOpenSession(db) {
  return db.prepare(`SELECT * FROM cash_sessions WHERE status = 'open' ORDER BY id DESC LIMIT 1`).get() || null;
}
function getOpenSessionId(db) {
  const s = getOpenSession(db);
  return s ? s.id : null;
}

// Totales EN VIVO de una sesión (para la sesión abierta y para previsualizar el cierre).
function computeLiveTotals(db, sessionId) {
  const byMethod = db.prepare(
    `SELECT method, COALESCE(SUM(amount),0) AS total, COUNT(*) AS count
     FROM payments WHERE cash_session_id = ? GROUP BY method`
  ).all(sessionId);
  const income = { cash: 0, card: 0, transfer: 0 };
  let payments_count = 0;
  for (const r of byMethod) { income[r.method] = r.total; payments_count += r.count; }
  income.total = +(income.cash + income.card + income.transfer).toFixed(2);

  const mv = db.prepare(
    `SELECT type, method, COALESCE(SUM(amount),0) AS total
     FROM cash_movements WHERE cash_session_id = ? GROUP BY type, method`
  ).all(sessionId);
  const movements = { refund: 0, withdrawal: 0, deposit: 0, expense: 0 };
  // Movimientos SOLO en efectivo (los que de verdad mueven el cajón).
  const movements_cash = { refund: 0, withdrawal: 0, deposit: 0, expense: 0 };
  let cash_out = 0, cash_in = 0;
  for (const r of mv) {
    movements[r.type] = +((movements[r.type] || 0) + r.total).toFixed(2);
    const isCash = r.method === 'cash';
    if (isCash) movements_cash[r.type] = +((movements_cash[r.type] || 0) + r.total).toFixed(2);
    if (r.type === 'deposit') { if (isCash) cash_in += r.total; }
    else if (isCash) { cash_out += r.total; } // refund | withdrawal | expense
  }

  const ordersRow = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(pieces_count),0) AS pieces, COALESCE(SUM(total),0) AS sales
     FROM orders WHERE cash_session_id = ? AND cancelled_at IS NULL AND archived = 0`
  ).get(sessionId);
  const pendingRow = db.prepare(
    `SELECT COALESCE(SUM(balance),0) AS total FROM orders
     WHERE cash_session_id = ? AND cancelled_at IS NULL AND archived = 0 AND balance > 0`
  ).get(sessionId);

  return { income, movements, movements_cash, payments_count, cash_in, cash_out,
    orders_received: ordersRow.n, pieces_received: ordersRow.pieces, sales_total: ordersRow.sales,
    pending_generated: pendingRow.total };
}

// Resumen normalizado que usan front y PDF, ya sea sesión abierta (en vivo)
// o cerrada (snapshot inmutable de la fila).
function summarize(db, session) {
  const opening = session.opening_cash || 0;
  if (session.status === 'closed') {
    const expected = session.expected_cash != null ? session.expected_cash
      : +(opening + (session.total_cash || 0) + (session.total_deposits || 0)
          - (session.total_refunds || 0) - (session.total_withdrawals || 0) - (session.total_expenses || 0)).toFixed(2);
    return {
      id: session.id, vendor: session.vendor, status: 'closed',
      opened_at: session.opened_at, closed_at: session.closed_at,
      opening_cash: opening, opening_denoms: parseDenoms(session.opening_denoms),
      closing_denoms: parseDenoms(session.closing_denoms),
      income: { cash: session.total_cash || 0, card: session.total_card || 0, transfer: session.total_transfer || 0,
                total: +((session.total_cash || 0) + (session.total_card || 0) + (session.total_transfer || 0)).toFixed(2) },
      movements: { refund: session.total_refunds || 0, withdrawal: session.total_withdrawals || 0,
                   deposit: session.total_deposits || 0, expense: session.total_expenses || 0 },
      expected_cash: expected,
      counted_cash: session.closing_cash_counted,
      difference: session.difference,
      orders_received: session.orders_received || 0,
      pieces_received: session.pieces_received || 0,
      pending_generated: session.pending_generated || 0,
      notes: session.notes, closing_notes: session.closing_notes,
    };
  }
  // Sesión abierta: cálculo en vivo.
  const t = computeLiveTotals(db, session.id);
  const expected = +(opening + t.income.cash + t.cash_in - t.cash_out).toFixed(2);
  return {
    id: session.id, vendor: session.vendor, status: 'open',
    opened_at: session.opened_at, closed_at: null,
    opening_cash: opening, opening_denoms: parseDenoms(session.opening_denoms),
    income: t.income, movements: t.movements, movements_cash: t.movements_cash,
    expected_cash: expected,
    counted_cash: null, difference: null,
    orders_received: t.orders_received, pieces_received: t.pieces_received,
    sales_total: t.sales_total, pending_generated: t.pending_generated,
    payments_count: t.payments_count,
    notes: session.notes, closing_notes: null,
  };
}

// El corte cerrado inmediatamente anterior (para la gráfica de proyección).
function previousClosed(db, beforeId) {
  const prev = db.prepare(
    `SELECT * FROM cash_sessions WHERE status = 'closed' AND id < ? ORDER BY id DESC LIMIT 1`
  ).get(beforeId);
  return prev ? summarize(db, prev) : null;
}

module.exports = {
  DENOMS, sumDenoms, parseDenoms,
  getOpenSession, getOpenSessionId,
  computeLiveTotals, summarize, previousClosed,
};
