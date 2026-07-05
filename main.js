'use strict';

const { app, BrowserWindow, session, ipcMain, shell, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const escpos = require('./src/print/escpos');

// Storage en userData cuando corre empaquetado (FN2).
process.env.BONSAI_STORAGE_DIR =
  process.env.BONSAI_STORAGE_DIR || path.join(app.getPath('userData'), 'storage');

const { startStandalone } = require('./src/server');
const { makeBackup } = require('./src/storage/backup');
const { readPreferences } = require('./src/storage/preferences');

let mainWindow = null;
let server = null;
let localPort = 0;

// Persistir el puerto local para preservar el origin entre relaunches (FN1).
function readSavedPort() {
  try {
    return parseInt(fs.readFileSync(path.join(app.getPath('userData'), '.bonsai-port'), 'utf8'), 10) || 0;
  } catch {
    return 0;
  }
}
function savePort(port) {
  try {
    fs.writeFileSync(path.join(app.getPath('userData'), '.bonsai-port'), String(port));
  } catch {}
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Bonsai Lavandería',
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  // Quitar el menú por defecto de Electron (File, Edit, View…).
  Menu.setApplicationMenu(null);

  // Permitir la cámara para el escaneo de QR en la Salida.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
    cb(permission === 'media');
  });

  registerPrintHandlers();

  const desiredPort = readSavedPort() || 4178;
  server = startStandalone(desiredPort);
  server.on('listening', () => {
    const port = server.address().port;
    localPort = port;
    savePort(port);
    createWindow(port);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(server.address().port);
    }
  });
});

// Respaldo automático al cerrar el programa (evita pérdidas por cierre inesperado).
let backupOnCloseDone = false;
app.on('before-quit', async (e) => {
  if (backupOnCloseDone) return;
  let prefs = {}; try { prefs = readPreferences(); } catch {}
  if (prefs.backup_on_close === false) return;
  e.preventDefault();
  backupOnCloseDone = true;
  try { await makeBackup(prefs.backup_dir, { tag: 'al-cerrar' }); } catch {}
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Envía un Buffer crudo a una cola de impresión de Windows (modo RAW).
function sendRaw(buffer, deviceName) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), `bonsai-ticket-${Date.now()}.bin`);
    try { fs.writeFileSync(tmp, buffer); } catch (e) { return resolve({ ok: false, reason: String(e.message || e) }); }
    const script = path.join(__dirname, 'src', 'print', 'raw-print.ps1');
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      env: { ...process.env, TICKET_FILE: tmp, TICKET_PRINTER: deviceName || '' },
      windowsHide: true,
    });
    let err = '';
    ps.stderr.on('data', (d) => { err += d.toString(); });
    ps.on('error', (e) => { try { fs.unlinkSync(tmp); } catch {} resolve({ ok: false, reason: String(e.message || e) }); });
    ps.on('close', (code) => { try { fs.unlinkSync(tmp); } catch {} resolve({ ok: code === 0, reason: err.trim() }); });
  });
}

// Detecta la miniprinter USB y crea su cola (elevado, pide UAC una vez).
function runThermalSetup() {
  return new Promise((resolve) => {
    const resultFile = path.join(os.tmpdir(), `bonsai-setup-${Date.now()}.json`);
    const script = path.join(__dirname, 'src', 'print', 'setup-printer.ps1');
    const inner = `-NoProfile -ExecutionPolicy Bypass -File "${script}" -ResultFile "${resultFile}"`;
    const command = `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '${inner}'`;
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true });
    let err = '';
    ps.stderr.on('data', (d) => { err += d.toString(); });
    ps.on('error', (e) => resolve({ ok: false, message: String(e.message || e) }));
    ps.on('close', () => {
      try {
        const json = fs.readFileSync(resultFile, 'utf8');
        try { fs.unlinkSync(resultFile); } catch {}
        resolve(JSON.parse(json));
      } catch {
        resolve({ ok: false, message: err.trim() || 'Cancelado o sin permisos de administrador.' });
      }
    });
  });
}

// ---- Impresión silenciosa en la miniprinter (sin diálogo) ----
function registerPrintHandlers() {
  ipcMain.handle('setup-thermal', () => runThermalSetup());
  ipcMain.handle('open-folder', (e, dir) => { try { shell.openPath(dir); return true; } catch { return false; } });
  ipcMain.handle('pick-folder', async () => {
    const r = await dialog.showOpenDialog(mainWindow, { title: 'Carpeta de respaldo', properties: ['openDirectory', 'createDirectory'] });
    return (r.canceled || !r.filePaths.length) ? null : r.filePaths[0];
  });
  ipcMain.handle('restart-app', () => { app.relaunch(); app.exit(0); });

  // Descarga el PDF del ticket a un temporal y lo abre en el visor del sistema.
  ipcMain.handle('open-ticket-pdf', (e, orderId) => new Promise((resolve) => {
    const file = path.join(os.tmpdir(), `ticket-${orderId}-${Date.now()}.pdf`);
    const ws = fs.createWriteStream(file);
    http.get({ host: '127.0.0.1', port: localPort, path: `/api/orders/${orderId}/ticket/pdf` }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return resolve({ ok: false }); }
      res.pipe(ws);
      ws.on('finish', () => { ws.close(() => { shell.openPath(file); resolve({ ok: true, file }); }); });
    }).on('error', () => resolve({ ok: false }));
  }));

  // Descarga el PDF del corte de caja a un temporal y lo abre en el visor.
  ipcMain.handle('open-corte-pdf', (e, sessionId) => new Promise((resolve) => {
    const file = path.join(os.tmpdir(), `corte-${sessionId}-${Date.now()}.pdf`);
    const ws = fs.createWriteStream(file);
    http.get({ host: '127.0.0.1', port: localPort, path: `/api/cash-sessions/${sessionId}/pdf` }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return resolve({ ok: false }); }
      res.pipe(ws);
      ws.on('finish', () => { ws.close(() => { shell.openPath(file); resolve({ ok: true, file }); }); });
    }).on('error', () => resolve({ ok: false }));
  }));

  // Lista de impresoras instaladas, para el selector en Preferencias.
  ipcMain.handle('list-printers', async () => {
    try {
      if (!mainWindow) return [];
      const printers = await mainWindow.webContents.getPrintersAsync();
      return printers.map(p => ({ name: p.name, displayName: p.displayName, isDefault: p.isDefault }));
    } catch { return []; }
  });

  // Impresión térmica ESC/POS cruda (QR nativo, corte) — la vía robusta.
  ipcMain.handle('print-escpos', (evt, { ticket, opts }) => {
    try {
      const bytes = escpos.buildTicket(ticket, { width: opts && opts.width, mode: opts && opts.mode, openDrawer: opts && opts.openDrawer });
      return sendRaw(bytes, opts && opts.deviceName);
    } catch (e) { return Promise.resolve({ ok: false, reason: String(e.message || e) }); }
  });
  ipcMain.handle('print-corte', (evt, { corte, opts }) => {
    try {
      const bytes = escpos.buildCorte(corte, { width: opts && opts.width, openDrawer: opts && opts.openDrawer });
      return sendRaw(bytes, opts && opts.deviceName);
    } catch (e) { return Promise.resolve({ ok: false, reason: String(e.message || e) }); }
  });
  // Abre el cajón de dinero sin imprimir (ingresos/egresos en efectivo).
  ipcMain.handle('open-drawer', (evt, { opts } = {}) => {
    try {
      return sendRaw(escpos.buildDrawer(), opts && opts.deviceName);
    } catch (e) { return Promise.resolve({ ok: false, reason: String(e.message || e) }); }
  });
  ipcMain.handle('print-escpos-test', (evt, { opts }) => {
    try {
      const bytes = escpos.buildTest({ width: opts && opts.width, business: opts && opts.business });
      return sendRaw(bytes, opts && opts.deviceName);
    } catch (e) { return Promise.resolve({ ok: false, reason: String(e.message || e) }); }
  });

  // Imprime el HTML del ticket directo a la impresora indicada (o la default).
  ipcMain.handle('print-ticket', (evt, { html, opts }) => new Promise((resolve) => {
    const win = new BrowserWindow({ show: false });
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    let done = false;
    const finish = (r) => { if (done) return; done = true; resolve(r); setTimeout(() => { try { win.destroy(); } catch {} }, 400); };
    win.webContents.once('did-finish-load', () => {
      const printOpts = { silent: true, printBackground: true, margins: { marginType: 'none' } };
      if (opts && opts.deviceName) printOpts.deviceName = opts.deviceName;
      try {
        win.webContents.print(printOpts, (success, reason) => finish({ ok: success, reason }));
      } catch (e) { finish({ ok: false, reason: String(e.message || e) }); }
    });
    win.webContents.once('did-fail-load', () => finish({ ok: false, reason: 'no se pudo preparar el ticket' }));
  }));
}
