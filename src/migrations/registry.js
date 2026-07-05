'use strict';

// Registro ordenado de migraciones (FN4).
// Agregar una nueva: crear NNN_nombre.js y registrarlo aquí en orden.
// Subir CURRENT_SCHEMA_VERSION en src/version.js al mismo número.
const MIGRATIONS = [
  require('./001_initial'),
  require('./002_cash_sessions'),
  require('./003_service_default_qty'),
];

module.exports = { MIGRATIONS };
