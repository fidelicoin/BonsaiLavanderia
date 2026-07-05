'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const { runMigrations } = require('../migrations/runner');

// ============================================================
//  Storage por instalación + base única (FN2)
//  UNA SOLA SQLite por instalación: una lavandería = una base.
//   storage/
//     bonsai-lav.db        base de datos
//     files/               logos, tickets PDF
//     preferences.json     config local (negocio, impresora)
//     meta.json            cache informativo
//  La portabilidad se da exportando el .blav completo (FN5).
// ============================================================

let _db = null;
let _paths = null;

function resolveStorageDir() {
  // BONSAI_STORAGE_DIR permite a Electron apuntar a userData.
  // Por default: <raíz del proyecto>/storage  (modo standalone).
  const dir = process.env.BONSAI_STORAGE_DIR ||
    path.join(__dirname, '..', '..', 'storage');
  return dir;
}

function ensureDirs(storageDir) {
  fs.mkdirSync(storageDir, { recursive: true });
  fs.mkdirSync(path.join(storageDir, 'files'), { recursive: true });
}

function getPaths() {
  if (_paths) return _paths;
  const storageDir = resolveStorageDir();
  _paths = {
    storageDir,
    dbFile: path.join(storageDir, 'bonsai-lav.db'),
    filesDir: path.join(storageDir, 'files'),
    preferencesFile: path.join(storageDir, 'preferences.json'),
    metaFile: path.join(storageDir, 'meta.json'),
  };
  return _paths;
}

function getDb() {
  if (_db) return _db;
  const paths = getPaths();
  ensureDirs(paths.storageDir);

  const db = new Database(paths.dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  runMigrations(db);

  _db = db;
  return _db;
}

function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
  }
}

module.exports = { getDb, getPaths, closeDb };
