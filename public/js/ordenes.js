'use strict';

// Pedidos — seguimiento en tablero kanban (f7: SE1, SE2, SE4, SE5).
window.Views = window.Views || {};

window.Views.ordenes = (function () {
  const A = window.App;
  const COLS = [
    { key: 'received', label: 'Recibida' },
    { key: 'in_process', label: 'En proceso' },
    { key: 'ready', label: 'Lista' },
    { key: 'delivered', label: 'Entregada' },
  ];
  const NEXT = { received: 'in_process', in_process: 'ready', ready: 'delivered' };
  const STATUS_OPTS = [
    { v: '', l: 'Todos (tablero)' },
    { v: 'received', l: 'Recibida' },
    { v: 'in_process', l: 'En proceso' },
    { v: 'ready', l: 'Lista' },
    { v: 'delivered', l: 'Entregada' },
    { v: 'cancelled', l: 'Cancelada' },
  ];
  let filters = { search: '', from: '', to: '', status: '', overdue: false };
  let searchTimer = null;

  async function render() {
    A.$('#view').innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-list-check"></i> Pedidos</h1></div>
      <div class="card" style="margin-bottom:16px;">
        <div class="toolbar" style="margin:0;align-items:flex-end;">
          <div class="topbar-search" style="max-width:260px;"><i class="ti ti-search"></i><input id="f-q" placeholder="Folio, cliente o teléfono…" autocomplete="off" value="${A.esc(filters.search)}"></div>
          <div class="field"><label>Estado</label><select class="select" id="f-status">${STATUS_OPTS.map(o => `<option value="${o.v}" ${filters.status === o.v ? 'selected' : ''}>${o.l}</option>`).join('')}</select></div>
          <div class="field"><label>Desde (entrada)</label><input type="date" class="input" id="f-from" value="${filters.from}"></div>
          <div class="field"><label>Hasta (entrada)</label><input type="date" class="input" id="f-to" value="${filters.to}"></div>
          <label class="field" style="flex-direction:row;align-items:center;gap:7px;cursor:pointer;"><input type="checkbox" id="f-overdue" ${filters.overdue ? 'checked' : ''} style="width:16px;height:16px;"> Solo atrasados</label>
          <div class="spacer"></div>
          <button class="btn btn-ghost" id="f-clear"><i class="ti ti-x"></i> Limpiar</button>
        </div>
      </div>
      <div id="kb-wrap"></div>`;

    const apply = () => { readFilters(); refresh(); };
    A.$('#f-q').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(apply, 250); };
    A.$('#f-status').onchange = apply;
    A.$('#f-from').onchange = apply;
    A.$('#f-to').onchange = apply;
    A.$('#f-overdue').onchange = apply;
    A.$('#f-clear').onclick = () => {
      filters = { search: '', from: '', to: '', status: '', overdue: false };
      A.$('#f-q').value = ''; A.$('#f-status').value = ''; A.$('#f-from').value = ''; A.$('#f-to').value = ''; A.$('#f-overdue').checked = false;
      refresh();
    };
    await refresh();
  }

  function readFilters() {
    filters.search = A.$('#f-q').value.trim();
    filters.status = A.$('#f-status').value;
    filters.from = A.$('#f-from').value;
    filters.to = A.$('#f-to').value;
    filters.overdue = A.$('#f-overdue').checked;
  }

  // Construye el querystring para /api/orders. Las fechas (día local elegido) se
  // convierten al rango ISO/UTC con el que se guarda received_at.
  function buildQuery() {
    const p = new URLSearchParams();
    if (filters.search) p.set('search', filters.search);
    if (filters.status) p.set('status', filters.status);
    if (filters.from) p.set('date_from', new Date(filters.from + 'T00:00:00').toISOString());
    if (filters.to) p.set('date_to', new Date(filters.to + 'T23:59:59.999').toISOString());
    if (filters.overdue) p.set('overdue', '1');
    const s = p.toString();
    return s ? '?' + s : '';
  }

  function isOverdue(o) { return o.status !== 'delivered' && o.promised_at && new Date(o.promised_at) < new Date(); }

  async function refresh() {
    const all = await A.api('/api/orders' + buildQuery());
    const wrap = A.$('#kb-wrap');
    if (!wrap) return;
    if (filters.status) renderList(all, wrap);   // estado concreto → tabla (incluye entregadas/canceladas)
    else renderBoard(all, wrap);                 // sin estado → tablero kanban
  }

  function renderBoard(all, wrap) {
    const todayStr = new Date().toDateString();
    const dateFiltered = !!(filters.from || filters.to);
    const groups = { received: [], in_process: [], ready: [], delivered: [] };
    for (const o of all) {
      if (o.status === 'cancelled') continue; // los cancelados no van al tablero
      if (o.status === 'delivered') {
        // Sin filtro de fecha solo las de hoy; con filtro, las del rango elegido.
        if (dateFiltered || (o.delivered_at && new Date(o.delivered_at).toDateString() === todayStr)) groups.delivered.push(o);
      } else groups[o.status].push(o);
    }
    wrap.innerHTML = `<div id="kb" class="kanban">${COLS.map(c => `
      <div class="kcol" data-status="${c.key}">
        <h4>${c.key === 'delivered' && !dateFiltered ? 'Entregada (hoy)' : c.label} <span class="cnt">${groups[c.key].length}</span></h4>
        <div class="kcol-drop">${groups[c.key].map(o => card(o)).join('') || '<div class="kcol-empty muted">Suelta aquí</div>'}</div>
      </div>`).join('')}</div>`;

    A.$$('.kcard').forEach(el => {
      el.querySelector('.open').onclick = (e) => { e.stopPropagation(); openDetail(el.dataset.id); };
      const adv = el.querySelector('.adv');
      if (adv) adv.onclick = async (e) => {
        e.stopPropagation();
        const o = all.find(x => String(x.id) === el.dataset.id);
        await moveTo(o, o.status === 'ready' ? 'delivered' : NEXT[o.status]);
      };
    });

    wireDragDrop(all);
  }

  function renderList(all, wrap) {
    const label = (STATUS_OPTS.find(o => o.v === filters.status) || {}).l || 'Pedidos';
    const rows = all.map(o => `
      <tr class="clickable" data-id="${o.id}">
        <td><strong>${A.esc(o.folio)}</strong></td>
        <td>${A.esc(o.customer_name || 'Mostrador')}</td>
        <td>${A.fdate(o.received_at)}</td>
        <td class="${isOverdue(o) ? 'amt-warn' : ''}">${A.fdate(o.promised_at)}</td>
        <td>${A.statusPill(o)}</td>
        <td class="sub">${o.balance > 0 ? A.money(o.balance) : '—'}</td>
      </tr>`).join('');
    wrap.innerHTML = `
      <div class="card">
        <div class="toolbar" style="margin:0 0 8px;"><div class="card-title" style="margin:0;">${A.esc(label)}</div><div class="spacer"></div><span class="muted">${all.length} pedido(s)</span></div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Folio</th><th>Cliente</th><th>Entrada</th><th>Entrega</th><th>Estado</th><th class="r">Saldo</th></tr></thead>
          <tbody>${rows || '<tr class="empty-row"><td colspan="6">Sin pedidos con estos filtros</td></tr>'}</tbody>
        </table></div>
      </div>`;
    A.$$('#kb-wrap tr[data-id]').forEach(tr => tr.onclick = () => openDetail(tr.dataset.id));
  }

  // Cambia el estado de una orden (adelante o atrás). A 'delivered' usa el
  // flujo de entrega (cobra el saldo si hay). Refresca el tablero.
  async function moveTo(o, status) {
    if (!o || !status || o.status === status) return;
    let done;
    if (status === 'delivered') done = await window.OrderActions.entregar(o, { print: true });
    else done = await window.OrderActions.setStatus(o, status);
    if (done) { refresh(); if (window.refreshSidebar) window.refreshSidebar(); }
  }

  // Arrastrar y soltar tarjetas entre columnas (mouse).
  function wireDragDrop(all) {
    let draggedId = null;
    A.$$('.kcard[draggable="true"]').forEach(el => {
      el.addEventListener('dragstart', (e) => { draggedId = el.dataset.id; el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.dataset.id); });
      el.addEventListener('dragend', () => { el.classList.remove('dragging'); A.$$('.kcol').forEach(c => c.classList.remove('drop-target')); });
    });
    A.$$('.kcol').forEach(col => {
      col.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; col.classList.add('drop-target'); });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('drop-target'); });
      col.addEventListener('drop', async (e) => {
        e.preventDefault();
        col.classList.remove('drop-target');
        const id = draggedId || e.dataTransfer.getData('text/plain');
        const o = all.find(x => String(x.id) === String(id));
        if (o) await moveTo(o, col.dataset.status);
      });
    });
  }

  function card(o) {
    const advLabel = o.status === 'ready' ? 'Entregar' : o.status === 'received' ? 'A proceso' : 'A lista';
    const draggable = o.status !== 'delivered';
    return `<div class="kcard ${isOverdue(o) ? 'over' : ''}" data-id="${o.id}" draggable="${draggable}">
      <div><span class="folio">${A.esc(o.folio)}</span> ${A.statusPill(o)}</div>
      <div class="meta">${A.esc(o.customer_name || 'Mostrador')} · ${o.pieces_count} pzas</div>
      <div class="meta">Entrega ${A.fdate(o.promised_at)}${o.balance > 0 ? ` · <strong class="amt-warn">Saldo ${A.money(o.balance)}</strong>` : ' · pagado'}</div>
      <div class="toolbar" style="margin:10px 0 0;gap:6px;">
        <button class="btn btn-ghost btn-mini open"><i class="ti ti-eye"></i> Ver</button>
        ${o.status !== 'delivered' ? `<button class="btn btn-mini adv">${advLabel} <i class="ti ti-arrow-right"></i></button>` : ''}
      </div>
    </div>`;
  }

  async function openDetail(id) {
    const o = await A.api('/api/orders/' + id);
    const lines = o.items.map(it => {
      const q = it.pricing_mode === 'por_kilo' ? `${it.weight} kg` : `${it.qty} pza`;
      return `<tr><td>${A.esc(it.description || '')}</td><td>${q}</td><td class="sub">${A.money(it.subtotal)}</td></tr>`;
    }).join('');
    const pays = o.payments.map(p => `<div class="muted">${A.fdate(p.paid_at)} · ${A.money(p.amount)}</div>`).join('') || '<div class="muted">Sin pagos</div>';
    A.modal({
      title: `Folio ${o.folio}`, width: 600,
      bodyHtml: `
        <div>${A.statusPill(o)} · <strong>${A.esc(o.customer ? o.customer.name : 'Mostrador')}</strong> <span class="muted">${A.esc(o.customer && o.customer.phone || '')}</span></div>
        <div class="muted" style="margin:6px 0 12px;"><i class="ti ti-calendar"></i> Entrada ${A.fdate(o.received_at)} · Entrega ${A.fdate(o.promised_at)}</div>
        ${o.notes ? `<div class="card" style="background:var(--brand-light);border-color:var(--brand);margin:0 0 12px;"><i class="ti ti-note"></i> <strong>Observaciones:</strong> ${A.esc(o.notes)}</div>` : ''}
        <table class="data-table"><thead><tr><th>Prenda</th><th>Cant.</th><th class="r">Subtotal</th></tr></thead><tbody>${lines}</tbody></table>
        <div class="row" style="justify-content:space-between;margin-top:14px;">
          <div>${pays}</div>
          <div style="text-align:right"><div class="muted">Total ${A.money(o.total)} · Pagado ${A.money(o.advance)}</div><div class="big-total ${o.balance > 0 ? 'amt-warn' : 'amt-ok'}" style="font-size:22px">Saldo ${A.money(o.balance)}</div></div>
        </div>`,
      footButtons: [
        { label: 'Reimprimir', icon: 'ti-printer', onClick: () => A.printTicket(o.id, 'ticket', false) },
        { label: 'PDF', icon: 'ti-file-type-pdf', onClick: () => A.openTicketPdf(o.id) },
        ...(o.status !== 'delivered' && o.status !== 'cancelled' ? [{ label: 'Cancelar', kind: 'danger', icon: 'ti-ban', onClick: async (close) => { const r = await window.OrderActions.cancelar(o); if (r) { close(); refresh(); if (window.refreshSidebar) window.refreshSidebar(); } } }] : []),
        ...(o.balance > 0 && o.status !== 'cancelled' ? [{ label: 'Cobrar', icon: 'ti-cash', onClick: async (close) => { const u = await window.OrderActions.cobrar(o); if (u) { close(); refresh(); } } }] : []),
        ...(o.status !== 'delivered' && o.status !== 'cancelled' ? [{ label: o.balance > 0 ? 'Cobrar y entregar' : 'Entregar', kind: 'primary', icon: 'ti-circle-check', onClick: async (close) => { const d = await window.OrderActions.entregar(o, { print: true }); if (d) { close(); refresh(); if (window.refreshSidebar) window.refreshSidebar(); } } }] : []),
      ],
    });
  }

  return render;
})();
