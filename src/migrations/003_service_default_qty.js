'use strict';

// 003_service_default_qty — cantidad/peso por defecto de cada servicio.
//   * services.default_qty: valor con el que se precarga la línea al elegir el
//     servicio en "Recibir ropa" (ej. lavado por kilo con mínimo de 2 kg).
//   Aplica a peso (por_kilo) o a piezas (por_pieza); para servicio fijo no se usa.
// Forward-only: una vez publicada, nunca se edita.
module.exports = {
  version: 3,
  name: 'service_default_qty',
  up(db) {
    db.exec(`
      ALTER TABLE services ADD COLUMN default_qty REAL NOT NULL DEFAULT 0;
    `);
  },
};
