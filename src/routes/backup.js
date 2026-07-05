'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { buildBlav, makeBackup, restoreFromBuffer, resolveBackupDir } = require('../storage/backup');
const { pickFolderNative } = require('../storage/pick-folder');
const { readPreferences } = require('../storage/preferences');

// Exportar / importar / respaldar (.blav). Montado en /api.
module.exports = function backupRouter() {
  const router = express.Router();

  // Descargar una copia a cualquier lugar (Exportar).
  router.get('/export', async (req, res) => {
    try {
      const { buffer, filename } = await buildBlav();
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.end(buffer);
    } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
  });

  // Selector de carpeta nativo para el modo navegador (mac/linux). El servidor
  // corre local, así que el diálogo se abre en la misma máquina del usuario.
  router.post('/backup/pick-dir', async (req, res) => {
    const r = await pickFolderNative('Carpeta de respaldo de Bonsai');
    if (r.ok) return res.json({ ok: true, dir: r.dir });
    if (r.canceled) return res.json({ ok: false, canceled: true });
    res.status(500).json({ error: r.reason || 'No se pudo abrir el selector de carpeta' });
  });

  // Respaldar ahora en la carpeta configurada.
  router.post('/backup/now', async (req, res) => {
    try { const dest = await makeBackup(readPreferences().backup_dir, { tag: 'manual' }); res.json({ ok: true, path: dest }); }
    catch (e) { res.status(500).json({ error: String(e.message || e) }); }
  });

  // Carpeta de respaldo efectiva + lista de respaldos existentes.
  router.get('/backup/list', (req, res) => {
    const dir = resolveBackupDir(readPreferences().backup_dir);
    let items = [];
    try {
      items = fs.readdirSync(dir).filter(f => f.endsWith('.blav'))
        .map(f => { const s = fs.statSync(path.join(dir, f)); return { name: f, size: s.size, mtime: s.mtimeMs }; })
        .sort((a, b) => b.mtime - a.mtime);
    } catch {}
    res.json({ dir, items });
  });

  // Importar (restaurar) desde un .blav. Reemplaza los datos actuales.
  router.post('/import', express.raw({ type: '*/*', limit: '300mb' }), async (req, res) => {
    try {
      if (!req.body || !req.body.length) return res.status(400).json({ error: 'No se recibió ningún archivo' });
      const info = await restoreFromBuffer(req.body, readPreferences().backup_dir);
      res.json({ ok: true, needs_restart: true, ...info });
    } catch (e) { res.status(400).json({ error: String(e.message || e) }); }
  });

  return router;
};
