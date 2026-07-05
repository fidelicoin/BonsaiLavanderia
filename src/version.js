'use strict';

// ============================================================
//  Versionado en tres dimensiones (FN3)
//  Mismas reglas que Bonsai PM/FC:
//   - migración forward-only; una vez publicada, nunca se edita
//   - cada migración corre dentro de una transacción
//   - rechazar un .blav con schema mayor que el que la app soporta
// ============================================================

// Versión de producto (semver) — la que ve el usuario.
const APP_VERSION = '1.0.0';

// Versión del esquema de la base (entero) — controla las migraciones.
// Se incrementa en 1 por cada migración nueva en src/migrations/registry.js.
const CURRENT_SCHEMA_VERSION = 3;

// Versión del formato de exportación .blav (entero).
// Se incrementa solo si cambia la estructura del paquete .blav.
const FORMAT_VERSION = 1;

module.exports = {
  APP_VERSION,
  CURRENT_SCHEMA_VERSION,
  FORMAT_VERSION,
};
