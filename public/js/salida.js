'use strict';

// Entregar ropa — por lista o por escaneo de QR (f7b: SA1–SA3).
// La confirmación de cobro/entrega se abre en MODAL (sin bajar la pantalla).
window.Views = window.Views || {};

window.Views.salida = (function () {
  const A = window.App;
  let scanner = null;
  let pending = [];

  async function stopScanner() {
    if (scanner) { try { await scanner.stop(); } catch {} try { scanner.clear(); } catch {} scanner = null; }
  }

  async function render() {
    await stopScanner();
    const root = A.$('#view');
    root.innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-arrow-up-circle"></i> Entregar ropa</h1></div>
      <div class="card">
        <div class="field-label" style="margin-bottom:10px;">Escanea el QR del ticket, o busca al cliente por nombre, teléfono o folio</div>
        <div class="scan-row">
          <div class="scan-box">
            <i class="ti ti-user-search"></i>
            <input id="scan-input" placeholder="Nombre, teléfono o folio… o escanea el QR" autocomplete="off">
          </div>
          <button class="btn btn-lg" id="cam-btn"><i class="ti ti-camera"></i> Usar cámara</button>
        </div>
        <div id="qr-reader" style="display:none;margin-top:14px;max-width:440px;"></div>
      </div>
      <div class="card">
        <div class="toolbar" style="margin:0 0 8px;align-items:center;">
          <div class="card-title" style="margin:0;">Pedidos por entregar</div>
          <div class="spacer"></div>
          <select class="select" id="pend-status" style="max-width:180px;">
            <option value="">Todos los estados</option>
            <option value="ready">Lista</option>
            <option value="in_process">En proceso</option>
            <option value="received">Recibida</option>
          </select>
          <span class="muted" id="pend-count"></span>
        </div>
        <div id="pend-list"><div class="muted">Cargando…</div></div>
      </div>`;
    const input = A.$('#scan-input');
    input.focus();
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') resolve(input.value.trim()); });
    input.addEventListener('input', () => filterList(input.value.trim()));
    A.$('#pend-status').addEventListener('change', () => filterList(input.value.trim()));
    A.$('#cam-btn').onclick = toggleCamera;
    await loadPending();
  }

  async function loadPending() {
    const all = await A.api('/api/orders');
    pending = all.filter(o => o.status !== 'delivered');
    const rank = { ready: 0, in_process: 1, received: 2 };
    pending.sort((a, b) => (rank[a.status] - rank[b.status]) || (new Date(a.promised_at || 0) - new Date(b.promised_at || 0)));
    filterList(A.$('#scan-input') ? A.$('#scan-input').value.trim() : '');
  }

  function filterList(q) {
    q = (q || '').toLowerCase();
    const st = A.$('#pend-status') ? A.$('#pend-status').value : '';
    let rows = st ? pending.filter(o => o.status === st) : pending;
    if (q) rows = rows.filter(o =>
      String(o.folio).toLowerCase().includes(q) || (o.customer_name || '').toLowerCase().includes(q) || (o.customer_phone || '').toLowerCase().includes(q));
    const cnt = A.$('#pend-count'); if (cnt) cnt.textContent = `${rows.length} pedido(s)`;
    const list = A.$('#pend-list'); if (!list) return;
    list.innerHTML = rows.length ? rows.map(pickRow).join('') : '<div class="muted" style="padding:12px;">No hay pedidos pendientes con ese dato.</div>';
    A.$$('#pend-list .pick-row').forEach(el => el.onclick = () => openOrder(el.dataset.id));
  }

  function pickRow(o) {
    const overdue = o.promised_at && new Date(o.promised_at) < new Date();
    return `<div class="pick-row ${overdue ? 'over' : ''}" data-id="${o.id}">
      <div>
        <div><span class="pick-folio">${A.esc(o.folio)}</span> ${A.statusPill(o)}</div>
        <div class="pick-name">${A.esc(o.customer_name || 'Mostrador')}${o.customer_phone ? ' · ' + A.esc(o.customer_phone) : ''}</div>
        <div class="muted"><i class="ti ti-calendar"></i> Entrega ${A.fdate(o.promised_at)} · ${o.pieces_count} pzas</div>
      </div>
      <div style="text-align:right;">
        <div class="pick-saldo ${o.balance > 0 ? 'amt-warn' : 'amt-ok'}">${o.balance > 0 ? 'Saldo ' + A.money(o.balance) : 'Pagado ✓'}</div>
        <button class="btn btn-primary">Abrir <i class="ti ti-chevron-right"></i></button>
      </div>
    </div>`;
  }

  async function openOrder(id) { const order = await A.api('/api/orders/' + id); await stopScanner(); openOrderModal(order); }

  async function resolve(value) {
    if (!value) return;
    let order = null;
    try { order = await A.api('/api/orders/by-qr/' + encodeURIComponent(value)); } catch {}
    if (!order) {
      try {
        const r = await A.api('/api/search?q=' + encodeURIComponent(value));
        const hit = r.orders.find(o => String(o.folio).toLowerCase() === value.toLowerCase()) || (r.orders.length === 1 ? r.orders[0] : null);
        if (hit) order = await A.api('/api/orders/' + hit.id);
      } catch {}
    }
    if (!order) { filterList(value); return; }
    await stopScanner();
    openOrderModal(order);
  }

  function openOrderModal(order) {
    const notReady = order.status !== 'ready' && order.status !== 'delivered';
    const lines = order.items.map(it => {
      const q = it.pricing_mode === 'por_kilo' ? `${it.weight} kg` : `${it.qty} pza`;
      return `<tr><td>${A.esc(it.description || '')}</td><td>${q}</td><td class="sub">${A.money(it.subtotal)}</td></tr>`;
    }).join('');
    const body = `
      <div class="row" style="justify-content:space-between;align-items:flex-start;">
        <div>
          <div>${A.statusPill(order)}</div>
          <div style="margin-top:8px;font-size:18px;font-weight:700;">${A.esc(order.customer ? order.customer.name : 'Mostrador')}</div>
          <div class="muted">${A.esc(order.customer && order.customer.phone || '')}</div>
          <div class="muted" style="margin-top:6px;"><i class="ti ti-calendar"></i> Entrada ${A.fdate(order.received_at)} · Entrega ${A.fdate(order.promised_at)}</div>
          <div class="muted">${order.pieces_count} pzas${order.total_weight ? ' · ' + order.total_weight + ' kg' : ''}</div>
          ${order.customer && order.customer.notes ? `<div style="color:var(--warn);margin-top:6px;"><i class="ti ti-alert-triangle"></i> ${A.esc(order.customer.notes)}</div>` : ''}
        </div>
        <div style="text-align:right">
          <div class="muted">Total ${A.money(order.total)} · Pagado ${A.money(order.advance)}</div>
          <div class="big-total ${order.balance > 0 ? 'amt-warn' : 'amt-ok'}">Saldo ${A.money(order.balance)}</div>
        </div>
      </div>
      ${notReady ? `<div class="card" style="background:var(--warn-bg);border-color:#f3d99c;margin:14px 0 0;"><i class="ti ti-alert-triangle"></i> Este pedido aún no está marcado como <strong>Lista</strong> (va en ${A.STATUS_LABEL[order.status]}). Verifica antes de entregar.</div>` : ''}
      ${order.notes ? `<div class="card" style="background:var(--brand-light);border-color:var(--brand);margin:14px 0 0;"><i class="ti ti-note"></i> <strong>Observaciones del pedido:</strong> ${A.esc(order.notes)}</div>` : ''}
      <table class="data-table" style="margin-top:12px"><thead><tr><th>Prenda</th><th>Cant.</th><th class="r">Subtotal</th></tr></thead><tbody>${lines}</tbody></table>
      ${order.status === 'delivered' ? `<div class="card" style="margin-top:12px;background:var(--pos-bg);"><i class="ti ti-circle-check"></i> Entregado el ${A.fdate(order.delivered_at)}.</div>` : ''}`;

    const foot = [
      { label: 'Reimprimir', icon: 'ti-printer', onClick: () => A.printTicket(order.id, 'ticket', false) },
      { label: 'PDF', icon: 'ti-file-type-pdf', onClick: () => A.openTicketPdf(order.id) },
    ];
    if (order.status !== 'delivered') {
      foot.push({
        label: order.balance > 0 ? 'Cobrar y entregar' : 'Confirmar y entregar', kind: 'primary', icon: 'ti-circle-check',
        onClick: async (close) => {
          const done = await window.OrderActions.entregar(order, { print: true });
          if (done) { close(); loadPending(); if (window.refreshSidebar) window.refreshSidebar(); const i = A.$('#scan-input'); if (i) { i.value = ''; i.focus(); } }
        },
      });
    } else { foot.push({ label: 'Cerrar', onClick: (c) => c() }); }
    A.modal({ title: `Folio ${order.folio}`, width: 600, bodyHtml: body, footButtons: foot });
  }

  async function toggleCamera() {
    const reader = A.$('#qr-reader');
    if (scanner) { await stopScanner(); reader.style.display = 'none'; return; }
    if (!window.Html5Qrcode) {
      await new Promise((ok, err) => { const s = document.createElement('script'); s.src = '/vendor/html5-qrcode.min.js'; s.onload = ok; s.onerror = err; document.head.appendChild(s); }).catch(() => A.toast('No se pudo cargar el escáner', 'err'));
    }
    if (!window.Html5Qrcode) return;
    reader.style.display = 'block';
    scanner = new window.Html5Qrcode('qr-reader');
    try { await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, (text) => resolve(text), () => {}); }
    catch { A.toast('No se pudo abrir la cámara (revisa permisos)', 'err'); reader.style.display = 'none'; scanner = null; }
  }

  return render;
})();
