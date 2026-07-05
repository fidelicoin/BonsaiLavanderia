'use strict';

const { SCHEMA_SQL } = require('../db/schema');

// 001_initial — carga el esquema completo desde schema.js.
// Reglas: forward-only, una vez publicada nunca se edita.
module.exports = {
  version: 1,
  name: 'initial',
  up(db) {
    db.exec(SCHEMA_SQL);
    // Inicializar el contador de folios.
    db.prepare(
      `INSERT OR IGNORE INTO counters (name, value) VALUES ('order_folio', 0)`
    ).run();
  },
};
