'use strict';

const { MIGRATIONS } = require('./registry');

// _meta helpers -------------------------------------------------
function getMeta(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM _meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
function setMeta(db, key, value) {
  db.prepare(
    `INSERT INTO _meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, String(value));
}

// Asegura que exista _meta antes de leer la versión de esquema.
function ensureMetaTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT);`);
}

function getSchemaVersion(db) {
  ensureMetaTable(db);
  const v = getMeta(db, 'schema_version', '0');
  return parseInt(v, 10) || 0;
}

// Corre todas las migraciones pendientes, cada una en su propia transacción.
// Forward-only: rechaza una base cuyo schema sea mayor que el soportado.
function runMigrations(db) {
  ensureMetaTable(db);
  const current = getSchemaVersion(db);
  const target = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0);

  if (current > target) {
    throw new Error(
      `La base tiene schema_version ${current}, mayor que el soportado por esta app (${target}). ` +
      `Actualiza Bonsai Lavandería antes de abrir estos datos.`
    );
  }

  const pending = MIGRATIONS
    .filter((m) => m.version > current)
    .sort((a, b) => a.version - b.version);

  for (const m of pending) {
    const tx = db.transaction(() => {
      m.up(db);
      setMeta(db, 'schema_version', m.version);
    });
    tx();
  }

  return { from: current, to: getSchemaVersion(db), applied: pending.length };
}

module.exports = { runMigrations, getSchemaVersion, getMeta, setMeta };
