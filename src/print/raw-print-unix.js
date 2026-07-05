'use strict';

// Envío RAW de bytes ESC/POS en macOS/Linux vía CUPS (`lp -o raw`).
// Es el equivalente Unix de raw-print.ps1 (Windows). En Windows la impresión
// la hace Electron por winspool, así que aquí degradamos con gracia.

const { spawn } = require('child_process');

const isUnix = process.platform !== 'win32';

// Manda un Buffer crudo a una cola CUPS. Sin impresora -> la predeterminada
// del sistema. Resuelve { ok, reason }.
function sendRawUnix(buffer, printerName) {
  return new Promise((resolve) => {
    if (!isUnix) return resolve({ ok: false, reason: 'La impresión RAW por servidor solo está disponible en macOS/Linux' });
    const args = ['-o', 'raw'];
    if (printerName) args.unshift('-d', printerName);
    let lp;
    try { lp = spawn('lp', args); }
    catch (e) { return resolve({ ok: false, reason: String(e.message || e) }); }
    let err = '';
    lp.stderr.on('data', (d) => { err += d.toString(); });
    lp.on('error', (e) => resolve({ ok: false, reason: 'No se encontró "lp" (CUPS): ' + String(e.message || e) }));
    lp.on('close', (code) => resolve({ ok: code === 0, reason: err.trim() || (code !== 0 ? 'lp devolvió código ' + code : '') }));
    lp.stdin.on('error', () => {}); // evita EPIPE si lp termina antes de tiempo
    lp.stdin.end(buffer);
  });
}

// Lista las colas CUPS instaladas. Devuelve [{ name, isDefault }].
function listPrintersUnix() {
  return new Promise((resolve) => {
    if (!isUnix) return resolve([]);
    let ps;
    try { ps = spawn('lpstat', ['-e']); }
    catch { return resolve([]); }
    let out = '';
    ps.stdout.on('data', (d) => { out += d.toString(); });
    ps.on('error', () => resolve([]));
    ps.on('close', () => {
      const names = out.split('\n').map((s) => s.trim()).filter(Boolean);
      if (!names.length) return resolve([]);
      // La predeterminada se obtiene con `lpstat -d`.
      let pd;
      try { pd = spawn('lpstat', ['-d']); }
      catch { return resolve(names.map((n) => ({ name: n, isDefault: false }))); }
      let dout = '';
      pd.stdout.on('data', (x) => { dout += x.toString(); });
      pd.on('error', () => resolve(names.map((n) => ({ name: n, isDefault: false }))));
      pd.on('close', () => {
        const m = dout.match(/:\s*(\S+)/);
        const def = m ? m[1] : '';
        resolve(names.map((n) => ({ name: n, isDefault: n === def })));
      });
    });
  });
}

module.exports = { sendRawUnix, listPrintersUnix, serverRawSupported: isUnix };
