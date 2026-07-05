'use strict';

// Catálogo base de servicios (SC3). Idempotente: solo siembra si está vacío
// o cuando se pide reseed explícito. Precios sugeridos editables por el mostrador.
const BASE_SERVICES = [
  { name: 'Lavado por kilo',          kind: 'lavado',           pricing_mode: 'por_kilo',    unit_price: 25,  default_qty: 2, order_index: 1 },
  { name: 'Lavado y planchado (kilo)', kind: 'lavado_planchado', pricing_mode: 'por_kilo',    unit_price: 40,  default_qty: 2, order_index: 2 },
  { name: 'Planchado por pieza',      kind: 'planchado',        pricing_mode: 'por_pieza',   unit_price: 12,  default_qty: 1, order_index: 3 },
  { name: 'Tintorería (por pieza)',   kind: 'tintoreria',       pricing_mode: 'por_pieza',   unit_price: 80,  default_qty: 1, order_index: 4 },
  { name: 'Edredón / cobija',         kind: 'lavado',           pricing_mode: 'por_servicio', unit_price: 150, default_qty: 0, order_index: 5 },
];

function seedServices(db, { force = false } = {}) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM services').get().n;
  if (count > 0 && !force) return { seeded: 0, skipped: true };
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO services (name, kind, pricing_mode, unit_price, default_qty, active, order_index, created_at, updated_at)
     VALUES (@name, @kind, @pricing_mode, @unit_price, @default_qty, 1, @order_index, @now, @now)`
  );
  const tx = db.transaction(() => {
    for (const s of BASE_SERVICES) insert.run({ ...s, now });
  });
  tx();
  return { seeded: BASE_SERVICES.length, skipped: false };
}

module.exports = { seedServices, BASE_SERVICES };
