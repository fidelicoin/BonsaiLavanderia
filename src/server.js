'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');

const version = require('./version');
const { getDb, getPaths } = require('./db');
const { seedServices } = require('./db/seed');
const { readPreferences, writePreferences } = require('./storage/preferences');

const customersRouter = require('./routes/customers');
const servicesRouter = require('./routes/services');
const ordersRouter = require('./routes/orders');
const searchRouter = require('./routes/search');
const dashboardRouter = require('./routes/dashboard');
const reportsRouter = require('./routes/reports');
const cashSessionsRouter = require('./routes/cashsessions');
const backupRouter = require('./routes/backup');
const printRouter = require('./routes/print');
const { makeBackup } = require('./storage/backup');

// createApp() reusable: standalone (npm run server) o embebido en Electron.
// Mismo patrón de Bonsai FC.
function createApp() {
  const db = getDb();
  // Sembrar el catálogo base la primera vez (idempotente).
  seedServices(db);

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Cache no-store en /api (datos siempre frescos en el mostrador).
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // --- About (AP1) ---
  app.get('/api/about', (req, res) => {
    res.json({
      app: 'Bonsai Lavandería',
      app_version: version.APP_VERSION,
      schema_version: version.CURRENT_SCHEMA_VERSION,
      format_version: version.FORMAT_VERSION,
      storage_dir: getPaths().storageDir,
      db_file: getPaths().dbFile,
    });
  });

  // --- Preferencias del negocio (AP1 / LC6) ---
  app.get('/api/preferences', (req, res) => res.json(readPreferences()));
  app.put('/api/preferences', (req, res) => res.json(writePreferences(req.body || {})));
  app.post('/api/preferences/check-path', (req, res) => {
    const dir = (req.body && req.body.path) || '';
    try {
      const ok = fs.existsSync(dir) && fs.statSync(dir).isDirectory();
      res.json({ ok, writable: ok });
    } catch {
      res.json({ ok: false, writable: false });
    }
  });

  // --- Dominios ---
  app.use('/api/customers', customersRouter(db));
  app.use('/api/services', servicesRouter(db));
  app.use('/api/orders', ordersRouter(db));
  app.use('/api/search', searchRouter(db));
  app.use('/api/dashboard', dashboardRouter(db));
  app.use('/api/reports', reportsRouter(db));
  app.use('/api/cash-sessions', cashSessionsRouter(db));
  app.use('/api/print', printRouter());
  app.use('/api', backupRouter());

  // --- Frontend estático ---
  app.use(express.static(path.join(__dirname, '..', 'public')));

  return app;
}

// Arranque standalone -------------------------------------------------
// Auto-respaldo periódico (cada 2 horas) a la carpeta configurada.
function startAutoBackup() {
  const TWO_HOURS = 2 * 60 * 60 * 1000;
  return setInterval(() => {
    try { makeBackup(readPreferences().backup_dir).catch(() => {}); } catch {}
  }, TWO_HOURS);
}

function startStandalone(port = process.env.PORT || 0) {
  const app = createApp();
  startAutoBackup();
  const server = app.listen(port, '127.0.0.1', () => {
    const actual = server.address().port;
    // Persistir el puerto para preservar el origin del BrowserWindow (FN1).
    try {
      fs.writeFileSync(path.join(getPaths().storageDir, '..', '.bonsai-port'), String(actual));
    } catch {}
    console.log(`Bonsai Lavandería server escuchando en http://127.0.0.1:${actual}`);
  });
  return server;
}

module.exports = { createApp, startStandalone };

// `node src/server.js` -> arranca standalone.
if (require.main === module) {
  startStandalone(process.env.PORT || 4178);
}
