'use strict';

// Configuración del negocio (PK3) + respaldo/importación .blav (FN5 / PK2).
window.Views = window.Views || {};

window.Views.prefs = (function () {
  const A = window.App;

  async function render() {
    const p = await A.api('/api/preferences');
    const F = (id, label, val, type = 'text', extra = '') =>
      `<div class="field"><label>${label}</label><input class="input" id="${id}" type="${type}" value="${A.esc(val ?? '')}" ${extra}></div>`;
    A.$('#view').innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-settings"></i> Configuración</h1></div>

      <div class="card">
        <div class="card-title">Datos del negocio</div>
        <div class="row">${F('p-name', 'Nombre del negocio', p.business_name)}${F('p-phone', 'Teléfono', p.phone)}</div>
        <div class="row" style="margin-top:12px;">${F('p-address', 'Dirección', p.address)}</div>
      </div>

      <div class="card">
        <div class="card-title">Miniprinter</div>
        <div class="row">
          <div class="field" style="min-width:240px;"><label>Impresora</label>
            <select class="select" id="p-printer"><option value="">Impresora predeterminada del sistema</option></select></div>
          <button class="btn" id="p-detect"><i class="ti ti-plug-connected"></i> Detectar/crear</button>
          <button class="btn" id="p-test"><i class="ti ti-printer"></i> Imprimir prueba</button>
        </div>
        <div class="row" style="margin-top:12px;">
          <div class="field"><label>Ancho</label><select class="select" id="p-width">
            <option value="80" ${p.printer_width == 80 ? 'selected' : ''}>80 mm</option>
            <option value="58" ${p.printer_width == 58 ? 'selected' : ''}>58 mm</option></select></div>
          <div class="field" style="min-width:230px;"><label>Modo de impresión</label><select class="select" id="p-mode">
            <option value="escpos" ${p.print_mode !== 'driver' ? 'selected' : ''}>Térmica ESC/POS (directo + QR)</option>
            <option value="driver" ${p.print_mode === 'driver' ? 'selected' : ''}>Impresora normal (driver)</option></select></div>
        </div>
        <label class="muted" style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;width:fit-content;">
          <input type="checkbox" id="p-drawer" ${p.open_drawer !== false ? 'checked' : ''}> Abrir el cajón de dinero al cobrar (venta, entrega y movimientos en efectivo)</label>
        <div class="muted" id="printer-note" style="margin-top:12px;"></div>
      </div>

      <div class="card">
        <div class="card-title">Ticket y operación</div>
        <div class="row">
          ${F('p-prefix', 'Prefijo de folio', p.folio_prefix, 'text', 'style="width:120px"')}
          ${F('p-days', 'Días default de entrega', p.default_delivery_days, 'number', 'min="0" style="width:110px"')}
        </div>
        <div class="row" style="margin-top:12px;">
          ${F('p-cur-sym', 'Símbolo de moneda', p.currency_symbol, 'text', 'style="width:90px"')}
          ${F('p-cur-code', 'Código de moneda', p.currency_code, 'text', 'style="width:100px"')}
          <div class="field" style="flex:1;min-width:260px;"><label>Leyenda del ticket</label><input class="input" id="p-legend" value="${A.esc(p.ticket_legend)}"></div>
        </div>
        <div class="toolbar" style="margin:14px 0 0;justify-content:flex-end;"><button class="btn btn-primary" id="p-save"><i class="ti ti-device-floppy"></i> Guardar configuración</button></div>
      </div>

      <div class="card">
        <div class="card-title">Respaldo automático</div>
        <div class="muted" style="margin-bottom:12px;">Se guarda un respaldo <strong>cada 2 horas</strong> y <strong>al cerrar el programa</strong> en la carpeta elegida. Se conservan los últimos 20.</div>
        <div class="row">
          <div class="field" style="flex:1;min-width:300px;"><label>Carpeta de respaldo</label>
            <input class="input" id="p-backup-dir" value="${A.esc(p.backup_dir)}" placeholder="Por defecto: carpeta de datos de la app" readonly></div>
          <button class="btn" id="p-pick"><i class="ti ti-folder"></i> Elegir carpeta</button>
          <button class="btn" id="p-backup-now"><i class="ti ti-device-floppy"></i> Respaldar ahora</button>
        </div>
        <label class="muted" style="display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;width:fit-content;">
          <input type="checkbox" id="p-backup-close" ${p.backup_on_close !== false ? 'checked' : ''}> Respaldar también al cerrar el programa</label>
        <div class="muted" id="backup-status" style="margin-top:10px;"></div>
      </div>

      <div class="card">
        <div class="card-title">Copia manual / restaurar</div>
        <div class="muted" style="margin-bottom:12px;">Exporta una copia <code>.blav</code> a cualquier lugar (USB, otra PC), o <strong>importa</strong> una para restaurar tus datos.</div>
        <div class="toolbar" style="margin:0;">
          <button class="btn" id="p-export"><i class="ti ti-download"></i> Exportar copia</button>
          <button class="btn" id="p-import"><i class="ti ti-upload"></i> Importar copia (restaurar)</button>
          <input type="file" id="p-import-file" accept=".blav" style="display:none">
        </div>
      </div>`;

    // Selector de impresoras según el entorno.
    const sel = A.$('#p-printer');
    const env = A.getPrintEnv();
    if (A.isDesktop()) {
      // Windows (app de escritorio): impresoras vía Electron.
      const printers = await window.bonsai.listPrinters();
      printers.forEach(pr => { const o = document.createElement('option'); o.value = pr.name; o.textContent = (pr.displayName || pr.name) + (pr.isDefault ? ' (predeterminada)' : ''); if (pr.name === p.printer_name) o.selected = true; sel.appendChild(o); });
      A.$('#p-detect').innerHTML = '<i class="ti ti-plug-connected"></i> Detectar/crear';
    } else if (env.server_raw) {
      // macOS/Linux (navegador): colas CUPS vía el servidor.
      try {
        const printers = await A.api('/api/print/printers');
        printers.forEach(pr => { const o = document.createElement('option'); o.value = pr.name; o.textContent = pr.name + (pr.isDefault ? ' (predeterminada)' : ''); if (pr.name === p.printer_name) o.selected = true; sel.appendChild(o); });
      } catch {}
      A.$('#p-detect').innerHTML = '<i class="ti ti-refresh"></i> Refrescar / Cómo instalar';
      // En navegador (mac/linux) el propio servidor abre el selector nativo del SO.
    } else {
      // Navegador sin impresión directa: queda el diálogo del sistema.
      sel.disabled = true; A.$('#p-detect').disabled = true; A.$('#p-pick').disabled = true;
    }
    renderPrinterNote(env);

    A.$('#p-save').onclick = save;
    A.$('#p-detect').onclick = detectPrinter;
    A.$('#p-test').onclick = async () => { await save(); await A.printTicketTest(); };

    A.$('#p-pick').onclick = async () => {
      // App de escritorio (Windows): diálogo nativo vía Electron.
      if (window.bonsai && window.bonsai.pickFolder) {
        const dir = await window.bonsai.pickFolder();
        if (dir) { A.$('#p-backup-dir').value = dir; await save(); loadBackupStatus(); }
        return;
      }
      // Navegador (mac/linux): el servidor local abre el selector nativo del sistema.
      try {
        const r = await A.postJSON('/api/backup/pick-dir', {});
        if (r && r.ok && r.dir) { A.$('#p-backup-dir').value = r.dir; await save(); loadBackupStatus(); }
      } catch (e) { A.toast(e.message || 'No se pudo abrir el selector de carpeta', 'err'); }
    };
    A.$('#p-backup-close').onchange = save;
    A.$('#p-backup-now').onclick = async () => {
      try { const r = await A.postJSON('/api/backup/now', {}); A.toast('Respaldo creado', 'ok'); loadBackupStatus(); }
      catch (e) { A.toast(e.message, 'err'); }
    };
    A.$('#p-export').onclick = () => { window.location.href = '/api/export'; };
    A.$('#p-import').onclick = () => A.$('#p-import-file').click();
    A.$('#p-import-file').onchange = (e) => { const f = e.target.files[0]; if (f) confirmImport(f); e.target.value = ''; };

    loadBackupStatus();
  }

  async function loadBackupStatus() {
    try {
      const r = await A.api('/api/backup/list');
      const el = A.$('#backup-status'); if (!el) return;
      const last = r.items[0] ? ` · último ${A.fdate(r.items[0].mtime)}` : '';
      el.innerHTML = `Guardando en <code>${A.esc(r.dir)}</code> · ${r.items.length} respaldo(s)${last}`;
    } catch {}
  }

  function confirmImport(file) {
    A.modal({
      title: 'Importar respaldo', width: 500,
      bodyHtml: `<p>Vas a restaurar desde <strong>${A.esc(file.name)}</strong>.</p>
        <p style="color:var(--neg)"><i class="ti ti-alert-triangle"></i> Esto <strong>reemplazará todos los datos actuales</strong> (pedidos, clientes, precios) por los del respaldo.</p>
        <p class="muted">Antes de reemplazar se guarda automáticamente un respaldo de seguridad de tus datos actuales. La app se reiniciará al terminar.</p>`,
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: 'Importar y reemplazar', kind: 'danger', icon: 'ti-upload', onClick: async (close) => {
          try {
            const res = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo importar');
            close();
            A.toast('Respaldo importado. Reiniciando…', 'ok');
            setTimeout(() => { if (window.bonsai && window.bonsai.restartApp) window.bonsai.restartApp(); else location.reload(); }, 1200);
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
  }

  // Indica con qué SO/método se imprime, según el entorno actual.
  function renderPrinterNote(env) {
    const note = A.$('#printer-note'); if (!note) return;
    if (A.isDesktop()) {
      note.innerHTML = `<i class="ti ti-brand-windows"></i> <strong>Windows (app de escritorio).</strong> La miniprinter se detecta y crea sola con “Detectar/crear” (pide permiso de administrador una vez).`;
    } else if (env.server_raw) {
      note.innerHTML = `<i class="ti ti-brand-apple"></i> <strong>${A.esc(env.os_label)} (navegador).</strong> Se imprime por CUPS. Agrega la miniprinter como cola <strong>Raw</strong> en el sistema y elígela arriba. Pulsa “Cómo instalar” para ver los pasos.`;
    } else {
      note.innerHTML = `<i class="ti ti-device-desktop"></i> Navegador sin impresión directa: se usará el diálogo de impresión del sistema.`;
    }
  }

  async function detectPrinter() {
    // Windows: detección + creación de cola con permiso de administrador.
    if (A.isDesktop()) {
      A.toast('Buscando miniprinter… acepta el permiso de administrador', '');
      const r = await window.bonsai.setupThermalPrinter();
      if (!r || !r.ok) return A.toast(r && r.message ? r.message : 'No se pudo configurar la impresora', 'err');
      await A.postJSON('/api/preferences', { printer_name: r.printer, print_mode: 'escpos' }, 'PUT');
      await A.loadPrefs();
      A.toast(`Lista: ${r.printer} (${r.port})`, 'ok');
      return render();
    }
    // macOS/Linux: las colas se administran en el sistema (CUPS). Mostramos cómo.
    const env = A.getPrintEnv();
    if (env.server_raw) {
      A.modal({
        title: `Instalar la miniprinter en ${A.esc(env.os_label)}`, width: 560,
        bodyHtml: `<p>La térmica se agrega <strong>una sola vez</strong> como cola <strong>Raw</strong> (sin driver, porque la app ya genera los bytes ESC/POS):</p>
          <ol style="margin:8px 0 8px 18px;line-height:1.7;">
            <li>Conecta la miniprinter por USB y enciéndela.</li>
            <li>Abre <code>http://localhost:631</code> → <em>Administration → Add Printer</em>, o en Terminal:
              <pre style="background:var(--bg-soft,#f3f4f6);padding:8px;border-radius:6px;overflow:auto;">lpinfo -v        # busca la línea usb://...
lpadmin -p Termica -E -v "usb://..." -m raw</pre></li>
            <li>Vuelve aquí, pulsa <strong>Refrescar</strong> y elige <em>Termica</em> en la lista.</li>
          </ol>
          <p class="muted">Tras instalarla, usa “Imprimir prueba” para validar el QR y el corte.</p>`,
        footButtons: [{ label: 'Refrescar lista', kind: 'primary', icon: 'ti-refresh', onClick: (c) => { c(); render(); } }],
      });
      return;
    }
    A.toast('Solo disponible en la app de escritorio o en macOS/Linux', 'err');
  }

  async function save() {
    const v = (id) => A.$('#' + id).value;
    await A.postJSON('/api/preferences', {
      business_name: v('p-name'), phone: v('p-phone'), address: v('p-address'),
      printer_width: v('p-width'), printer_name: v('p-printer'), print_mode: v('p-mode'), open_drawer: A.$('#p-drawer').checked, folio_prefix: v('p-prefix'),
      default_delivery_days: Number(v('p-days')) || 0,
      currency_symbol: v('p-cur-sym'), currency_code: v('p-cur-code'), ticket_legend: v('p-legend'),
      backup_dir: v('p-backup-dir'), backup_on_close: A.$('#p-backup-close').checked,
    }, 'PUT');
    await A.loadPrefs();
    A.toast('Configuración guardada', 'ok');
  }

  return render;
})();
