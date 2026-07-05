'use strict';

// Router de la SPA + vistas (inicio, clientes, precios, acerca de) y la
// barra de Consulta rápida. Estilo familia Bonsai (FC) con marca aqua.
(function () {
  const A = window.App;
  const view = A.$('#view');

  const ROUTER = {
    dashboard: renderDashboard,
    entrada: () => window.Views.entrada(),
    salida: () => window.Views.salida(),
    ordenes: () => window.Views.ordenes(),
    clientes: renderClientes,
    servicios: renderServicios,
    corte: () => window.Views.corte(),
    prefs: () => window.Views.prefs(),
    ayuda: renderAyuda,
    about: renderAbout,
  };

  function go(name, arg) {
    A.$$('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.view === name));
    (ROUTER[name] || renderDashboard)(arg);
  }
  window.go = go;

  // ---------- Inicio / Tablero ----------
  async function renderDashboard() {
    view.innerHTML = `<div class="view-head"><h1 class="view-title"><i class="ti ti-home"></i> Inicio</h1></div>
      <div class="grid" id="kpis"></div><div id="dash-actions"></div>`;
    let d; try { d = await A.api('/api/dashboard'); } catch { d = null; }
    if (!d) { A.$('#kpis').innerHTML = '<div class="kpi">Sin datos</div>'; return; }
    const kpi = (ic, n, l, alert) => `<div class="kpi ${alert ? 'alert' : ''}"><div class="kpi-ic"><i class="ti ${ic}"></i></div><div class="n">${n}</div><div class="l">${l}</div></div>`;
    A.$('#kpis').innerHTML =
      kpi('ti-inbox', d.orders_today, `Pedidos recibidos hoy · ${d.pieces_today} pzas`) +
      kpi('ti-checks', d.pending.ready, 'Listos sin recoger') +
      kpi('ti-wash-machine', d.pending.in_process, 'En proceso') +
      kpi('ti-clock-exclamation', d.pending.overdue, 'Atrasados', d.pending.overdue > 0) +
      kpi('ti-cash', A.money(d.sales_today), 'Ventas de hoy') +
      kpi('ti-calendar-dollar', A.money(d.sales_month), 'Ventas del mes');
    A.$('#dash-actions').innerHTML = `<div class="card">
      <div class="toolbar" style="margin:0;">
        <button class="btn btn-primary btn-lg" onclick="go('entrada')"><i class="ti ti-arrow-down-circle"></i> Recibir ropa</button>
        <button class="btn btn-lg" onclick="go('salida')"><i class="ti ti-arrow-up-circle"></i> Entregar ropa</button>
        <button class="btn btn-lg" onclick="go('ordenes')"><i class="ti ti-list-check"></i> Ver pedidos</button>
      </div>
    </div>`;
  }

  // ---------- Clientes ----------
  async function renderClientes() {
    view.innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-users"></i> Clientes</h1>
        <button class="btn btn-primary" id="cl-new"><i class="ti ti-plus"></i> Nuevo cliente</button></div>
      <div class="card" style="margin-bottom:16px;"><div class="toolbar" style="margin:0;align-items:flex-end;">
        <div class="topbar-search" style="max-width:300px;"><i class="ti ti-search"></i><input id="cl-q" placeholder="Buscar por nombre o teléfono…"></div>
        <div class="field"><label>Última visita desde</label><input type="date" class="input" id="cl-from"></div>
        <div class="field"><label>Hasta</label><input type="date" class="input" id="cl-to"></div>
        <label class="field" style="flex-direction:row;align-items:center;gap:7px;cursor:pointer;"><input type="checkbox" id="cl-active"> Solo con pedidos</label>
        <div class="spacer"></div>
        <button class="btn btn-ghost" id="cl-clear"><i class="ti ti-x"></i> Limpiar</button>
      </div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Nombre</th><th>Teléfono</th><th>Pedidos</th><th>Última visita</th></tr></thead>
      <tbody id="rows"></tbody></table></div>`;
    const load = async () => {
      const q = A.$('#cl-q').value.trim();
      let rows = await A.api('/api/customers' + (q ? '?search=' + encodeURIComponent(q) : ''));
      const from = A.$('#cl-from').value, to = A.$('#cl-to').value;
      const fromTs = from ? new Date(from + 'T00:00:00').getTime() : null;
      const toTs = to ? new Date(to + 'T23:59:59.999').getTime() : null;
      const onlyActive = A.$('#cl-active').checked;
      rows = rows.filter(c => {
        if (onlyActive && !c.orders_count) return false;
        if (fromTs || toTs) {
          if (!c.last_visit) return false;
          const v = new Date(c.last_visit).getTime();
          if (fromTs && v < fromTs) return false;
          if (toTs && v > toTs) return false;
        }
        return true;
      });
      A.$('#rows').innerHTML = rows.length ? rows.map(c =>
        `<tr class="clickable" data-id="${c.id}"><td><strong>${A.esc(c.name)}</strong></td><td>${A.esc(c.phone || '—')}</td><td>${c.orders_count}</td><td>${c.last_visit ? A.fdate(c.last_visit) : '—'}</td></tr>`
      ).join('') : '<tr class="empty-row"><td colspan="4">Sin clientes con estos filtros</td></tr>';
      A.$$('#rows tr[data-id]').forEach(tr => tr.onclick = () => customerDetail(tr.dataset.id));
    };
    let t;
    A.$('#cl-q').oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
    A.$('#cl-from').onchange = load;
    A.$('#cl-to').onchange = load;
    A.$('#cl-active').onchange = load;
    A.$('#cl-clear').onclick = () => { A.$('#cl-q').value = ''; A.$('#cl-from').value = ''; A.$('#cl-to').value = ''; A.$('#cl-active').checked = false; load(); };
    A.$('#cl-new').onclick = () => customerForm();
    load();
  }

  function customerForm(existing) {
    A.modal({
      title: existing ? 'Editar cliente' : 'Nuevo cliente', width: 460,
      bodyHtml: `<div class="field"><label>Nombre *</label><input class="input" id="f-name" value="${A.esc(existing?.name || '')}"></div>
        <div class="field" style="margin-top:12px;"><label>Teléfono</label><input class="input" id="f-phone" value="${A.esc(existing?.phone || '')}"></div>
        <div class="field" style="margin-top:12px;"><label>Observaciones</label><input class="input" id="f-notes" value="${A.esc(existing?.notes || '')}" placeholder="ej. no usar suavizante"></div>`,
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: 'Guardar', kind: 'primary', icon: 'ti-device-floppy', onClick: async (close, m) => {
          const name = A.$('#f-name', m).value.trim();
          if (!name) return A.toast('El nombre es obligatorio', 'err');
          const body = { name, phone: A.$('#f-phone', m).value.trim(), notes: A.$('#f-notes', m).value.trim() };
          try {
            if (existing) await A.postJSON('/api/customers/' + existing.id, body, 'PATCH'); else await A.postJSON('/api/customers', body);
            A.toast('Cliente guardado', 'ok'); close(); renderClientes();
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
  }

  async function customerDetail(id) {
    const c = await A.api('/api/customers/' + id);
    const saldo = c.orders.reduce((s, o) => s + (o.status !== 'delivered' ? o.balance : 0), 0);
    A.modal({
      title: c.name, width: 600,
      bodyHtml: `<div class="muted"><i class="ti ti-phone"></i> ${A.esc(c.phone || 'Sin teléfono')}</div>
        ${c.notes ? `<div style="margin:8px 0;color:var(--warn);"><i class="ti ti-alert-triangle"></i> ${A.esc(c.notes)}</div>` : ''}
        ${saldo > 0 ? `<div style="margin:8px 0;"><strong class="amt-warn">Saldo pendiente: ${A.money(saldo)}</strong></div>` : ''}
        <table class="data-table" style="margin-top:10px;"><thead><tr><th>Folio</th><th>Fecha</th><th>Estado</th><th class="r">Saldo</th></tr></thead>
        <tbody>${c.orders.map(o => `<tr><td><strong>${A.esc(o.folio)}</strong></td><td>${A.fdate(o.received_at)}</td><td>${A.statusPill(o)}</td><td class="sub">${A.money(o.balance)}</td></tr>`).join('') || '<tr class="empty-row"><td colspan="4">Sin pedidos</td></tr>'}</tbody></table>`,
      footButtons: [
        { label: 'Editar', icon: 'ti-pencil', onClick: (close) => { close(); customerForm(c); } },
        { label: 'Nuevo pedido', kind: 'primary', icon: 'ti-plus', onClick: (close) => { close(); go('entrada', c); } },
      ],
    });
  }

  // ---------- Precios / Servicios ----------
  const MODE = { por_kilo: 'por kilo', por_pieza: 'por pieza', por_servicio: 'servicio fijo' };
  async function renderServicios() {
    view.innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-tag"></i> Precios</h1>
        <div class="toolbar" style="margin:0;">
          <button class="btn btn-ghost" id="sv-reseed" title="Agrega los servicios base si faltan"><i class="ti ti-refresh"></i> Recargar base</button>
          <button class="btn btn-primary" id="sv-new"><i class="ti ti-plus"></i> Nuevo</button>
        </div></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Nombre</th><th>Tipo</th><th>Cobro</th><th>Default</th><th>Precio</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div>`;
    const rows = await A.api('/api/services');
    const dqText = (s) => (s.pricing_mode === 'por_servicio' || !s.default_qty) ? '—' : s.default_qty + (s.pricing_mode === 'por_kilo' ? ' kg' : ' pz');
    A.$('#rows').innerHTML = rows.map(s =>
      `<tr><td><strong>${A.esc(s.name)}</strong></td><td>${A.esc(s.kind)}</td><td><span class="pill pill-brand">${MODE[s.pricing_mode] || s.pricing_mode}</span></td><td class="sub">${dqText(s)}</td><td class="sub">${A.money(s.unit_price)}</td>
       <td class="r"><button class="btn btn-mini" data-id="${s.id}"><i class="ti ti-pencil"></i> Editar</button></td></tr>`).join('');
    A.$$('#rows [data-id]').forEach(b => b.onclick = () => serviceForm(rows.find(x => x.id === +b.dataset.id)));
    A.$('#sv-new').onclick = () => serviceForm();
    A.$('#sv-reseed').onclick = async () => { await A.postJSON('/api/services/seed', {}); A.toast('Catálogo base verificado', 'ok'); renderServicios(); };
  }

  function serviceForm(existing) {
    const opt = (v, l, sel) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${l}</option>`;
    A.modal({
      title: existing ? 'Editar servicio' : 'Nuevo servicio', width: 520,
      bodyHtml: `
        <div class="field"><label>Nombre *</label><input class="input" id="s-name" value="${A.esc(existing?.name || '')}"></div>
        <div class="row" style="margin-top:12px;">
          <div class="field" style="flex:1;"><label>Tipo</label><select class="select" id="s-kind">
            ${['lavado','lavado_planchado','planchado','tintoreria'].map(k => opt(k, k, existing?.kind)).join('')}
          </select></div>
          <div class="field" style="flex:1;"><label>Cómo se cobra</label><select class="select" id="s-mode">
            ${opt('por_kilo','Por kilo',existing?.pricing_mode)}${opt('por_pieza','Por pieza',existing?.pricing_mode)}${opt('por_servicio','Servicio fijo',existing?.pricing_mode)}
          </select></div>
          <div class="field"><label>Precio</label><input class="input" id="s-price" type="number" min="0" step="0.01" value="${existing?.unit_price ?? 0}" style="width:120px"></div>
        </div>
        <div class="row" style="margin-top:12px;align-items:center;">
          <div class="field"><label>Cantidad por defecto <span id="s-dq-unit" class="muted"></span></label>
            <input class="input" id="s-default-qty" type="number" min="0" step="0.01" value="${existing?.default_qty ?? 0}" style="width:160px"></div>
          <div class="muted" style="flex:1;min-width:220px;font-size:12.5px;">Se precarga al elegir el servicio en Recibir ropa (ej. mínimo 2 kg en lavado por kilo).</div>
        </div>`,
      onMount(m) {
        const modeSel = A.$('#s-mode', m), unit = A.$('#s-dq-unit', m), dq = A.$('#s-default-qty', m);
        const updUnit = () => {
          const v = modeSel.value;
          unit.textContent = v === 'por_kilo' ? '(kg)' : v === 'por_pieza' ? '(piezas)' : '(no aplica)';
          dq.disabled = (v === 'por_servicio');
        };
        modeSel.onchange = updUnit; updUnit();
      },
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: 'Guardar', kind: 'primary', icon: 'ti-device-floppy', onClick: async (close, m) => {
          const body = { name: A.$('#s-name', m).value.trim(), kind: A.$('#s-kind', m).value, pricing_mode: A.$('#s-mode', m).value, unit_price: Number(A.$('#s-price', m).value) || 0, default_qty: Number(A.$('#s-default-qty', m).value) || 0 };
          if (!body.name) return A.toast('El nombre es obligatorio', 'err');
          try {
            if (existing) await A.postJSON('/api/services/' + existing.id, body, 'PATCH'); else await A.postJSON('/api/services', body);
            A.toast('Servicio guardado', 'ok'); close(); renderServicios();
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
  }

  // ---------- Ayuda (tutoriales guiados + atajos) ----------
  function renderAyuda() {
    const tuts = (window.Tour && window.Tour.list()) || [];
    const cards = tuts.map(t => `
      <div class="help-card" data-tut="${t.id}">
        <div class="help-card-ic"><i class="ti ${t.icon}"></i></div>
        <div class="help-card-txt">
          <div class="help-card-title">${A.esc(t.title)}</div>
          <div class="muted">${A.esc(t.desc || '')}</div>
        </div>
        <button class="btn btn-primary btn-mini" data-tut-start="${t.id}"><i class="ti ti-player-play"></i> Iniciar</button>
      </div>`).join('');

    const groups = (window.Hotkeys && window.Hotkeys.bySection()) || [];
    const keyRows = groups.map(g => `
      <div class="card" style="margin-bottom:14px;">
        <div class="card-title">${A.esc(g.section)}</div>
        <table class="data-table keys-table"><tbody>
          ${g.items.map(b => `<tr><td>${A.esc(b.desc)}</td><td class="r">${window.Hotkeys.chips(b)}</td></tr>`).join('')}
        </tbody></table>
      </div>`).join('');

    const sysLabel = A.isMac ? 'Mac (⌘)' : 'Windows (Ctrl)';

    view.innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-help"></i> Ayuda</h1></div>
      <div class="card" style="margin-bottom:16px;">
        <div class="card-title">Tutoriales guiados</div>
        <div class="muted" style="margin-bottom:12px;">Te llevamos paso a paso por la pantalla real. Pulsa «Iniciar» y sigue los globos; puedes salir cuando quieras con <kbd class="kbd">Esc</kbd>.</div>
        <div class="help-grid">${cards || '<div class="muted">No hay tutoriales disponibles.</div>'}</div>
      </div>
      <div class="card-title" style="display:flex;align-items:center;gap:8px;">Atajos de teclado <span class="pill pill-brand">${A.esc(sysLabel)}</span></div>
      <div class="muted" style="margin:4px 0 12px;">Detectamos tu sistema y mostramos las teclas correctas. En Mac el modificador es <kbd class="kbd">⌘</kbd>; en Windows es <kbd class="kbd">Ctrl</kbd>.</div>
      ${keyRows}`;

    A.$$('[data-tut-start]').forEach(b => b.onclick = () => window.Tour && window.Tour.run(b.dataset.tutStart));
  }

  // ---------- Acerca de ----------
  async function renderAbout() {
    const a = await A.api('/api/about');
    view.innerHTML = `<div class="view-head"><h1 class="view-title"><i class="ti ti-info-circle"></i> Acerca de</h1></div>
      <div class="card about-box" style="max-width:520px;margin:0 auto;">
        <div class="about-logo"><i class="ti ti-wash-machine"></i></div>
        <h3 style="margin:0;color:var(--brand-dark);">${a.app}</h3>
        <div class="muted" style="margin:2px 0 14px;">versión ${a.app_version}</div>
        <table class="about-table"><tr><td>Esquema</td><td>#${a.schema_version}</td></tr><tr><td>Formato .blav</td><td>#${a.format_version}</td></tr></table>
        <div class="muted" style="margin-top:14px;">App de escritorio independiente · offline · datos locales.</div>
      </div>
      <div class="card" style="max-width:520px;margin:14px auto 0;">
        <div class="card-title">Dónde se guardan tus datos</div>
        <div style="font-family:var(--font-mono);font-size:12.5px;word-break:break-all;background:var(--bg-secondary);padding:10px 12px;border-radius:var(--radius-md);">${A.esc(a.storage_dir || '—')}</div>
        <div class="toolbar" style="margin:12px 0 0;">
          <button class="btn" id="about-open-folder"><i class="ti ti-folder"></i> Abrir carpeta de datos</button>
          <button class="btn btn-ghost" onclick="go('prefs')"><i class="ti ti-download"></i> Respaldar (.blav)</button>
        </div>
        <div class="muted" style="margin-top:10px;">Aquí viven tus pedidos y clientes. Respáldalos con <strong>Exportar .blav</strong> en Configuración.</div>
      </div>`;
    const ofb = A.$('#about-open-folder');
    if (ofb) ofb.onclick = () => { if (window.bonsai && window.bonsai.openFolder) window.bonsai.openFolder(a.storage_dir); else A.toast('Disponible en la app de escritorio', 'warn'); };
  }

  // ---------- Consulta rápida ----------
  const qs = A.$('#quicksearch');
  let qsTimer = null, qsSeq = 0;
  // Busca y pinta resultados. `openSingle`: si hay un único pedido, lo abre (Enter).
  // El contador de secuencia descarta respuestas que llegan fuera de orden.
  async function runQuickSearch(q, openSingle) {
    const seq = ++qsSeq;
    const r = await A.api('/api/search?q=' + encodeURIComponent(q));
    if (seq !== qsSeq) return; // llegó una búsqueda más nueva: ignora esta
    if (openSingle && r.orders.length === 1) return quickOrderModal(await A.api('/api/orders/' + r.orders[0].id));
    quickResults(r, q);
  }
  // Búsqueda por cada letra (con debounce para no saturar al teclear rápido).
  qs.addEventListener('input', () => {
    clearTimeout(qsTimer);
    const q = qs.value.trim();
    if (!q) { qsSeq++; return; } // input vacío: cancela resultados pendientes
    qsTimer = setTimeout(() => runQuickSearch(q, false), 180);
  });
  // Enter: busca ya y, si hay un solo pedido, lo abre directo.
  qs.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    clearTimeout(qsTimer);
    const q = qs.value.trim(); if (!q) return;
    runQuickSearch(q, true);
  });
  // Atajo extra de conveniencia: «/» enfoca la búsqueda (fuera de campos de texto).
  // El resto de atajos (Mod+K/N/E/L/B, ?, Mod+Enter, Mod+S) los maneja Hotkeys.
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|select|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); qs.focus(); }
  });

  function quickOrderModal(o) {
    A.modal({
      title: `Folio ${o.folio}`, width: 460,
      bodyHtml: `<div>${A.statusPill(o)} · <strong>${A.esc(o.customer ? o.customer.name : 'Mostrador')}</strong></div>
        <div class="muted" style="margin:8px 0;">Entrega ${A.fdate(o.promised_at)} · Saldo ${A.money(o.balance)}</div>`,
      footButtons: [
        { label: 'Reimprimir', icon: 'ti-printer', onClick: () => A.printTicket(o.id, 'ticket', false) },
        { label: 'PDF', icon: 'ti-file-type-pdf', onClick: () => A.openTicketPdf(o.id) },
        ...(o.status !== 'delivered' ? [{ label: o.balance > 0 ? 'Cobrar y entregar' : 'Entregar', kind: 'primary', icon: 'ti-circle-check', onClick: async (close) => { const d = await window.OrderActions.entregar(o, { print: true }); if (d) close(); } }] : []),
      ],
    });
  }

  function quickResults(r, q) {
    view.innerHTML = `<div class="view-head"><h1 class="view-title"><i class="ti ti-search"></i> Resultados “${A.esc(q)}”</h1></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Folio</th><th>Cliente</th><th>Estado</th><th>Entrega</th><th class="r">Saldo</th></tr></thead>
      <tbody>${r.orders.map(o => `<tr class="clickable" data-id="${o.id}"><td><strong>${A.esc(o.folio)}</strong></td><td>${A.esc(o.customer_name || 'Mostrador')}</td><td>${A.statusPill(o)}</td><td>${A.fdate(o.promised_at)}</td><td class="sub">${A.money(o.balance)}</td></tr>`).join('') || '<tr class="empty-row"><td colspan="5">Sin coincidencias</td></tr>'}</tbody></table></div>`;
    A.$$('tr[data-id]').forEach(tr => tr.onclick = async () => quickOrderModal(await A.api('/api/orders/' + tr.dataset.id)));
  }

  // ---------- Resumen lateral ----------
  async function updateSidebarSummary() {
    try {
      const d = await A.api('/api/dashboard');
      A.$('#sidebar-summary').innerHTML = `
        <div class="summary-row"><span>Recibidos</span><strong>${d.orders_today}</strong></div>
        <div class="summary-row"><span>Listos</span><strong>${d.pending.ready}</strong></div>
        <div class="summary-row"><span>Ventas</span><strong>${A.money(d.sales_today)}</strong></div>`;
    } catch {}
  }
  window.refreshSidebar = updateSidebarSummary;

  // ---------- Indicador de plataforma (Windows / macOS · App / Navegador) ----------
  function renderPlatformBadge() {
    const env = A.getPrintEnv();
    const desktop = A.isDesktop();
    const icon = env.platform === 'darwin' ? 'ti-brand-apple'
      : env.platform === 'win32' ? 'ti-brand-windows'
      : 'ti-device-desktop';
    const mode = desktop ? 'App' : 'Navegador';
    // Verde en Windows (entorno probado), ámbar en Mac/navegador (vía CUPS).
    const tone = env.platform === 'win32'
      ? 'background:rgba(16,185,129,.12);color:#0f9d6b;'
      : 'background:rgba(245,158,11,.14);color:#b46a00;';
    const badge = A.$('#platform-badge');
    if (!badge) return;
    badge.style.cssText = 'display:inline-flex;align-items:center;gap:6px;margin-left:14px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;line-height:1;' + tone;
    badge.innerHTML = `<i class="ti ${icon}"></i> ${A.esc(env.os_label || '—')} · ${mode}`;
    badge.title = `Sistema: ${env.os_label || '—'} · Modo: ${desktop ? 'app de escritorio' : 'navegador'}`
      + ` · Impresión: ${desktop ? 'Electron' : (env.server_raw ? 'CUPS (servidor)' : 'diálogo del navegador')}`;
  }

  // ---------- Arranque ----------
  A.$$('.nav-item').forEach(a => a.addEventListener('click', () => go(a.dataset.view)));
  A.$('#btn-nueva').addEventListener('click', () => go('entrada'));
  A.$('#btn-salida').addEventListener('click', () => go('salida'));
  if (window.Hotkeys) window.Hotkeys.install();

  Promise.all([A.loadPrefs(), A.loadPrintEnv()]).then(() => {
    renderPlatformBadge();
    go('dashboard');
    updateSidebarSummary();
  });
})();
