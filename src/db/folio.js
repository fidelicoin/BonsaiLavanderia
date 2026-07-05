'use strict';

const crypto = require('crypto');

// Folio secuencial atómico (SC8). Nunca se reutiliza ni se salta.
// prefix configurable desde preferencias (ej. "A" -> "A0001").
function nextFolio(db, prefix = '', pad = 4) {
  const row = db.prepare(
    `UPDATE counters SET value = value + 1 WHERE name = 'order_folio' RETURNING value`
  ).get();
  const n = row ? row.value : 1;
  return `${prefix}${String(n).padStart(pad, '0')}`;
}

// Token impredecible para el QR del ticket (abre la salida).
// No codifica datos sensibles, solo identifica la orden.
function newQrToken() {
  return crypto.randomBytes(16).toString('hex');
}

module.exports = { nextFolio, newQrToken };
