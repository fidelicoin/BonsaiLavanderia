'use strict';

// Lógica compartida de órdenes: recálculo de totales, peso, piezas y saldo.
// total        = Σ subtotales de las líneas
// total_weight = Σ peso de las líneas (kg)
// pieces_count = Σ cantidad de piezas de las líneas
// balance      = total − Σ pagos     (advance = Σ pagos, para mostrar lo abonado)

// Redondeo por renglón a pesos enteros: la parte decimal < .50 se trunca y
// >= .50 sube (5.20 -> 5 ; 5.50 -> 6 ; 5.70 -> 6). El toFixed(2) previo evita
// que errores de coma flotante (p. ej. 5.499999) caigan del lado equivocado.
function roundLine(amount) {
  return Math.round(+(Number(amount) || 0).toFixed(2));
}

function computeSubtotal(item) {
  const price = Number(item.unit_price) || 0;
  const raw = item.pricing_mode === 'por_kilo'
    ? Number(item.weight || 0) * price   // por peso
    : Number(item.qty || 0) * price;     // por_pieza / por_servicio
  return roundLine(raw);
}

function recalcOrder(db, orderId) {
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
  let total = 0, weight = 0, pieces = 0;
  for (const it of items) {
    total += Number(it.subtotal) || 0;
    weight += Number(it.weight) || 0;
    pieces += Number(it.qty) || 0;
  }
  const paidRow = db.prepare('SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE order_id = ?').get(orderId);
  const paid = Number(paidRow.paid) || 0;
  total = +total.toFixed(2);
  weight = +weight.toFixed(3);
  const balance = +(total - paid).toFixed(2);

  db.prepare(
    `UPDATE orders SET total = ?, total_weight = ?, pieces_count = ?, advance = ?, balance = ?, updated_at = ?
     WHERE id = ?`
  ).run(total, weight, pieces, paid, balance, new Date().toISOString(), orderId);

  return { total, total_weight: weight, pieces_count: pieces, paid, balance };
}

function logEvent(db, orderId, type, extra = {}) {
  db.prepare(
    `INSERT INTO order_events (order_id, type, from_status, to_status, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(orderId, type, extra.from_status ?? null, extra.to_status ?? null, extra.note ?? null, new Date().toISOString());
}

// Transiciones válidas del estado de la orden.
const FLOW = ['received', 'in_process', 'ready', 'delivered'];
function isValidTransition(from, to) {
  if (from === to) return false;
  if (from === 'delivered') return false;          // de entregada no se regresa
  return FLOW.includes(from) && FLOW.includes(to); // adelante o reversa (salvo desde delivered)
}

module.exports = { computeSubtotal, roundLine, recalcOrder, logEvent, FLOW, isValidTransition };
