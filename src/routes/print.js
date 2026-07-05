'use strict';

// Impresión por el servidor para el modo navegador (sin Electron).
// En macOS/Linux el propio servidor habla con la miniprinter vía CUPS, así que
// se logra impresión ESC/POS silenciosa (QR nativo + corte) desde el navegador.
// En Windows se sigue imprimiendo por Electron; estas rutas solo informan.

const express = require('express');
const os = require('os');
const escpos = require('../print/escpos');
const { sendRawUnix, listPrintersUnix, serverRawSupported } = require('../print/raw-print-unix');

const OS_LABEL = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

module.exports = function printRouter() {
  const router = express.Router();

  // Entorno de impresión: plataforma y si el servidor puede imprimir RAW.
  router.get('/env', (req, res) => {
    res.json({
      platform: process.platform,
      os_label: OS_LABEL[process.platform] || process.platform,
      hostname: os.hostname(),
      server_raw: serverRawSupported,                 // mac/linux: lp -o raw
      raw_method: serverRawSupported ? 'cups' : 'none',
    });
  });

  // Lista de colas CUPS (selector de Preferencias en modo navegador).
  router.get('/printers', async (req, res) => {
    res.json(await listPrintersUnix());
  });

  // Imprime el ticket de una orden por CUPS (modo navegador, sin Electron).
  router.post('/escpos', async (req, res) => {
    const { ticket, opts } = req.body || {};
    if (!ticket) return res.status(400).json({ ok: false, reason: 'Falta el ticket' });
    try {
      const bytes = escpos.buildTicket(ticket, { width: opts && opts.width, mode: opts && opts.mode, openDrawer: opts && opts.openDrawer });
      res.json(await sendRawUnix(bytes, opts && opts.deviceName));
    } catch (e) { res.json({ ok: false, reason: String(e.message || e) }); }
  });

  // Imprime el ticket del corte de caja por CUPS (modo navegador, sin Electron).
  router.post('/corte', async (req, res) => {
    const { corte, opts } = req.body || {};
    if (!corte) return res.status(400).json({ ok: false, reason: 'Falta el corte' });
    try {
      const bytes = escpos.buildCorte(corte, { width: opts && opts.width, openDrawer: opts && opts.openDrawer });
      res.json(await sendRawUnix(bytes, opts && opts.deviceName));
    } catch (e) { res.json({ ok: false, reason: String(e.message || e) }); }
  });

  // Abre el cajón de dinero por CUPS (modo navegador, sin imprimir).
  router.post('/drawer', async (req, res) => {
    const { opts } = req.body || {};
    try {
      res.json(await sendRawUnix(escpos.buildDrawer(), opts && opts.deviceName));
    } catch (e) { res.json({ ok: false, reason: String(e.message || e) }); }
  });

  // Ticket de prueba ESC/POS por CUPS.
  router.post('/escpos-test', async (req, res) => {
    const { opts } = req.body || {};
    try {
      const bytes = escpos.buildTest({ width: opts && opts.width, business: opts && opts.business });
      res.json(await sendRawUnix(bytes, opts && opts.deviceName));
    } catch (e) { res.json({ ok: false, reason: String(e.message || e) }); }
  });

  return router;
};
