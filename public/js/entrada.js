'use strict';

// Recibir ropa — alta de orden (f6: RE1–RE8).
window.Views = window.Views || {};

window.Views.entrada = (function () {
  const A = window.App;
  let services = [];
  let st;
  let root;

  function blankItem() {
    const s = services[0];
    if (!s) return { service_id: null, description: '', pricing_mode: 'por_kilo', qty: 0, weight: 0, unit_price: 0 };
    const dq = Number(s.default_qty) || 0;
    return {
      service_id: s.id, description: '', pricing_mode: s.pricing_mode, unit_price: s.unit_price,
      qty: s.pricing_mode === 'por_kilo' ? 0 : (dq || 1),
      weight: s.pricing_mode === 'por_kilo' ? dq : 0,
    };
  }
  // Redondeo por renglón a pesos enteros: decimal < .50 trunca, >= .50 sube
  // (5.20 -> 5 ; 5.50 y 5.70 -> 6). Debe coincidir con computeSubtotal del backend.
  function subtotal(it) {
    const raw = it.pricing_mode === 'por_kilo' ? (Number(it.weight) || 0) * (Number(it.unit_price) || 0) : (Number(it.qty) || 0) * (Number(it.unit_price) || 0);
    return Math.round(+raw.toFixed(2));
  }
  const totals = () => st.items.reduce((a, it) => { a.total += subtotal(it); a.weight += Number(it.weight) || 0; a.pieces += Number(it.qty) || 0; return a; }, { total: 0, weight: 0, pieces: 0 });
  // Fecha/hora actual en horario de México (America/Mexico_City), sin depender
  // de la zona horaria del equipo.
  function mxNow() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', hour12: false,
    }).formatToParts(new Date());
    const g = (t) => parts.find(p => p.type === t).value;
    return { y: +g('year'), m: +g('month'), d: +g('day'), hour: (+g('hour')) % 24 };
  }
  // Entrega por defecto: mismo día si es antes de las 2 pm (hora México);
  // a partir de esa hora, el día siguiente.
  function defaultPromised() {
    const n = mxNow();
    const base = new Date(n.y, n.m - 1, n.d);
    if (n.hour >= 14) base.setDate(base.getDate() + 1);
    return A.localDate(base);
  }

  async function render(preCustomer) {
    // Estricto total: no se recibe ropa sin una caja abierta.
    try {
      const caja = await A.api('/api/cash-sessions/current');
      if (!caja.session) return renderNoCaja();
    } catch {}
    services = await A.api('/api/services?active=1');
    st = { customer: preCustomer || null, items: [blankItem()], promised: defaultPromised(), notes: '' };
    root = A.$('#view');
    root.innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-arrow-down-circle"></i> Recibir ropa</h1></div>
      <div class="card">
        <div class="card-title">Cliente</div>
        <div class="ac" id="cust-box"></div>
      </div>
      <div class="card">
        <div class="toolbar" style="margin:0 0 6px;"><div class="card-title" style="margin:0;">Prendas / servicios</div><div class="spacer"></div>
          <button class="btn" id="add-line"><i class="ti ti-plus"></i> Agregar línea</button></div>
        <table class="lines"><thead><tr>
          <th style="width:24%">Servicio</th><th>Descripción</th><th style="width:96px">Peso/Cant.</th>
          <th style="width:104px">Precio</th><th style="width:96px" class="r">Subtotal</th><th></th>
        </tr></thead><tbody id="lines"></tbody></table>
      </div>
      <div class="row" style="align-items:stretch;gap:16px;flex-wrap:wrap;">
        <div class="card" style="flex:1;min-width:300px;">
          <div class="row" style="align-items:flex-end;">
            <div class="field"><label>Fecha de entrega prometida</label><input type="date" id="promised" value="${st.promised}"></div>
            <button class="btn btn-mini" data-days="1">Mañana</button>
            <button class="btn btn-mini" data-days="2">2 días</button>
            <button class="btn btn-mini" data-days="3">3 días</button>
          </div>
          <div class="note-field" style="margin-top:16px;">
            <label><i class="ti ti-note"></i> Observaciones del pedido</label>
            <textarea id="notes" rows="2" placeholder="Manchas, color, instrucciones especiales… (se imprimen en el ticket)"></textarea>
          </div>
        </div>
        <div class="card" style="flex:1;min-width:320px;display:flex;flex-direction:column;">
          <div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;">
            <div>
              <div class="muted">Piezas <strong><span id="t-pieces">0</span></strong> · Peso <strong><span id="t-weight">0</span></strong> kg</div>
              <div class="big-total" style="font-size:30px;color:var(--brand-dark);margin-top:4px;">Total <span id="t-total">$0.00</span></div>
            </div>
            <div class="field"><label>Saldo</label><div class="big-total amt-warn" id="t-balance" style="font-size:22px">$0.00</div></div>
          </div>
          <div class="row" style="align-items:flex-end;flex-wrap:wrap;gap:10px;margin-top:12px;">
            <div class="field"><label>Abono / pago</label><input id="pay" type="number" min="0" step="0.01" placeholder="0.00" style="width:150px"></div>
            <button class="btn" id="pay-all"><i class="ti ti-cash"></i> Liquidar todo</button>
          </div>
          <div class="field" style="margin-top:12px;"><label>Método de pago</label>${A.payMethodField('pay-method', 'cash')}</div>
          <div class="toolbar" style="margin:auto 0 0;padding-top:16px;justify-content:flex-end;">
            <button class="btn" id="save-only"><i class="ti ti-device-floppy"></i> Guardar sin imprimir</button>
            <button class="btn btn-primary btn-lg" id="save-print"><i class="ti ti-printer"></i> Guardar e imprimir</button>
          </div>
        </div>
      </div>`;

    mountCustomer(); renderLines(); bind(); updateTotals();
  }

  function renderNoCaja() {
    A.$('#view').innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-arrow-down-circle"></i> Recibir ropa</h1></div>
      <div class="card" style="text-align:center;padding:34px;">
        <div style="font-size:42px;color:var(--brand);"><i class="ti ti-lock"></i></div>
        <h3 style="margin:8px 0 4px;">Primero abre la caja</h3>
        <div class="muted">No se pueden recibir pedidos ni cobrar sin una caja abierta. Abre el turno con el fondo inicial para empezar.</div>
        <div class="toolbar" style="justify-content:center;margin-top:16px;">
          <button class="btn btn-primary btn-lg" id="nc-open"><i class="ti ti-lock-open"></i> Ir a abrir caja</button>
        </div>
      </div>`;
    A.$('#nc-open').onclick = () => go('corte');
  }

  function mountCustomer() {
    const box = A.$('#cust-box');
    if (st.customer) {
      box.innerHTML = `<div class="row" style="align-items:center;">
        <div><strong style="font-size:16px;">${A.esc(st.customer.name)}</strong> <span class="muted">${A.esc(st.customer.phone || '')}</span>
        ${st.customer.notes ? `<div style="color:var(--warn);"><i class="ti ti-alert-triangle"></i> ${A.esc(st.customer.notes)}</div>` : ''}</div>
        <button class="btn btn-ghost btn-mini" id="cust-change"><i class="ti ti-x"></i> cambiar</button></div>`;
      A.$('#cust-change').onclick = () => { st.customer = null; mountCustomer(); };
      return;
    }
    box.innerHTML = `
      <div style="position:relative;max-width:520px;">
        <div class="scan-box">
          <i class="ti ti-user-search"></i>
          <input id="cust-search" placeholder="Escribe nombre o teléfono y presiona Enter…" autocomplete="off">
        </div>
        <div class="ac-list" id="cust-list" style="display:none"></div>
      </div>`;
    const input = A.$('#cust-search'), list = A.$('#cust-list');
    let timer, active = -1;

    // Al elegir cliente, salta directo a la primera línea (menos mouse).
    function focusFirstLine() {
      setTimeout(() => { const el = A.$('#lines input[data-f="weight"], #lines input[data-f="qty"]'); if (el) { el.focus(); el.select(); } }, 30);
    }
    async function pickExisting(id) { st.customer = await A.api('/api/customers/' + id); mountCustomer(); focusFirstLine(); }
    async function createNew(name) { if (!name) return; st.customer = await A.postJSON('/api/customers', { name }); A.toast(`Cliente «${name}» creado`, 'ok'); mountCustomer(); focusFirstLine(); }

    function highlight(i) {
      const els = A.$$('.ac-item', list);
      if (!els.length) { active = -1; return; }
      active = (i + els.length) % els.length;
      els.forEach((el, k) => el.classList.toggle('active', k === active));
      els[active].scrollIntoView({ block: 'nearest' });
    }

    async function runSearch() {
      const q = input.value.trim();
      const rows = q ? await A.api('/api/customers?search=' + encodeURIComponent(q)) : [];
      let html = rows.slice(0, 8).map(c => `<div class="ac-item" data-id="${c.id}"><i class="ti ti-user"></i><strong>${A.esc(c.name)}</strong> <small>${A.esc(c.phone || '')}</small></div>`).join('');
      if (q) html += `<div class="ac-item ac-new" data-new="1"><i class="ti ti-user-plus"></i> Crear cliente «${A.esc(q)}»</div>`;
      list.innerHTML = html; list.style.display = html ? 'block' : 'none';
      A.$$('.ac-item', list).forEach((item, k) => {
        item.onmouseenter = () => highlight(k);
        item.onclick = () => item.dataset.new ? createNew(q) : pickExisting(item.dataset.id);
      });
      highlight(0); // la primera opción siempre queda seleccionada
    }

    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 160); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
      else if (e.key === 'Escape') { list.style.display = 'none'; active = -1; }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const el = A.$$('.ac-item', list)[active];
        if (el) { el.dataset.new ? createNew(input.value.trim()) : pickExisting(el.dataset.id); }
        else { createNew(input.value.trim()); } // aún sin lista: si hay texto, lo crea
      }
    });
    input.focus();
  }

  function renderLines() {
    const tb = A.$('#lines');
    tb.innerHTML = st.items.map((it, i) => {
      const sName = svcName(it.service_id);
      const qtyField = it.pricing_mode === 'por_kilo'
        ? `<input type="number" min="0" step="0.01" data-i="${i}" data-f="weight" value="${it.weight || ''}" placeholder="kg">`
        : `<input type="number" min="0" step="1" data-i="${i}" data-f="qty" value="${it.qty || ''}" placeholder="pzas">`;
      return `<tr>
        <td><button type="button" class="svc-pick${it.service_id ? '' : ' is-empty'}" data-i="${i}">
          <span class="svc-name">${A.esc(sName)}</span><i class="ti ti-selector"></i></button></td>
        <td><input data-i="${i}" data-f="description" value="${A.esc(it.description)}" placeholder="ej. 3 camisas blancas"></td>
        <td class="num">${qtyField}</td>
        <td class="num"><input type="number" min="0" step="0.01" data-i="${i}" data-f="unit_price" value="${it.unit_price}"></td>
        <td class="sub" id="sub-${i}">${A.money(subtotal(it))}</td>
        <td class="r">${st.items.length > 1 ? `<button class="btn-icon" data-del="${i}"><i class="ti ti-trash"></i></button>` : ''}</td>
      </tr>`;
    }).join('');
    A.$$('#lines input[data-f]').forEach(inp => {
      inp.addEventListener('input', () => {
        const i = +inp.dataset.i, f = inp.dataset.f;
        st.items[i][f] = inp.value;
        A.$('#sub-' + i).textContent = A.money(subtotal(st.items[i]));
        updateTotals();
      });
    });
    A.$$('#lines .svc-pick').forEach(btn => {
      btn.onclick = (e) => { e.preventDefault(); openPicker(+btn.dataset.i, btn); };
      btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); openPicker(+btn.dataset.i, btn); } });
    });
    A.$$('#lines [data-del]').forEach(b => b.onclick = () => { st.items.splice(+b.dataset.del, 1); renderLines(); updateTotals(); });
  }

  // Aplica el servicio elegido a una línea: precarga modo, precio y cantidad/peso
  // por defecto del servicio.
  function applyService(i, id) {
    const s = services.find(x => x.id === id);
    if (!s || !st.items[i]) return;
    const dq = Number(s.default_qty) || 0;
    st.items[i].service_id = s.id; st.items[i].pricing_mode = s.pricing_mode; st.items[i].unit_price = s.unit_price;
    if (s.pricing_mode === 'por_kilo') { st.items[i].weight = dq; st.items[i].qty = 0; }
    else { st.items[i].qty = dq || 1; st.items[i].weight = 0; }
    renderLines(); updateTotals();
  }

  function svcName(id) { const s = services.find(x => x.id === id); return s ? s.name : 'Selecciona servicio…'; }
  function priceHint(s) {
    const unit = s.pricing_mode === 'por_kilo' ? ' /kg' : (s.pricing_mode === 'por_pieza' ? ' /pza' : '');
    return A.money(s.unit_price) + unit;
  }

  // ---- Selector de servicio: combobox con búsqueda + más vendidos (30 días) ----
  let pop = null, popIndex = -1, popActive = -1;

  function ensurePop() {
    if (pop) return;
    pop = document.createElement('div');
    pop.className = 'svc-pop';
    pop.innerHTML = `
      <div class="svc-search"><i class="ti ti-search"></i>
        <input id="svc-q" placeholder="Buscar servicio…" autocomplete="off"></div>
      <div class="svc-rows" id="svc-rows"></div>`;
    document.body.appendChild(pop);
    const q = pop.querySelector('#svc-q');
    q.addEventListener('input', () => fillPop(q.value));
    q.addEventListener('keydown', onPopKey);
    document.addEventListener('mousedown', (e) => {
      if (pop.classList.contains('open') && !pop.contains(e.target) && !e.target.closest('.svc-pick')) closePop();
    });
    window.addEventListener('resize', () => closePop());
    // Cierra al hacer scroll de la página, pero no al desplazar la propia lista.
    document.addEventListener('scroll', (e) => { if (pop.classList.contains('open') && !pop.contains(e.target)) closePop(); }, true);
  }

  // Secciones del listado: con búsqueda → resultados A–Z; sin búsqueda → "Más
  // vendidos" (top 5 de 30 días) + catálogo completo A–Z.
  function sectionsFor(query) {
    const q = query.trim().toLowerCase();
    const byName = (a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    if (q) return [{ items: services.filter(s => s.name.toLowerCase().includes(q)).sort(byName) }];
    const top = services.filter(s => (s.sold30 || 0) > 0)
      .sort((a, b) => (b.sold30 - a.sold30) || byName(a, b)).slice(0, 5);
    const out = [];
    if (top.length) out.push({ title: 'Más vendidos · 30 días', icon: 'ti-flame', items: top });
    out.push({ title: top.length ? 'Todos · A–Z' : null, icon: 'ti-list-letters', items: services.slice().sort(byName) });
    return out;
  }

  function fillPop(query) {
    const cur = st.items[popIndex] ? st.items[popIndex].service_id : null;
    const box = pop.querySelector('#svc-rows');
    let html = '';
    for (const sec of sectionsFor(query)) {
      if (!sec.items.length) continue;
      if (sec.title) html += `<div class="ac-group"><i class="ti ${sec.icon}"></i> ${A.esc(sec.title)}</div>`;
      html += sec.items.map(s => `
        <div class="ac-item${s.id === cur ? ' is-sel' : ''}" data-id="${s.id}">
          <span class="svc-row-name">${A.esc(s.name)}</span>
          <span class="svc-row-price">${priceHint(s)}</span>
          ${s.id === cur ? '<i class="ti ti-check svc-row-check"></i>' : ''}
        </div>`).join('');
    }
    box.innerHTML = html || `<div class="svc-empty"><i class="ti ti-mood-empty"></i> Sin resultados</div>`;
    const items = A.$$('.ac-item', box);
    items.forEach((el, k) => {
      el.onmouseenter = () => setPopActive(k);
      el.onmousedown = (e) => { e.preventDefault(); choosePop(+el.dataset.id); };
    });
    const sel = items.findIndex(el => el.classList.contains('is-sel'));
    popActive = -1; setPopActive(items.length ? (sel >= 0 ? sel : 0) : -1);
  }

  function setPopActive(i) {
    const items = A.$$('.ac-item', pop);
    if (!items.length) { popActive = -1; return; }
    popActive = (i + items.length) % items.length;
    items.forEach((el, k) => el.classList.toggle('active', k === popActive));
    items[popActive].scrollIntoView({ block: 'nearest' });
  }

  function onPopKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPopActive(popActive + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setPopActive(popActive - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); closePop(true); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const el = A.$$('.ac-item', pop)[popActive];
      if (el) choosePop(+el.dataset.id);
    }
  }

  function openPicker(i, anchor) {
    ensurePop();
    A.$$('.svc-pick.open').forEach(b => b.classList.remove('open'));
    popIndex = i;
    const r = anchor.getBoundingClientRect();
    const width = Math.max(r.width, 300);
    pop.classList.add('open');
    pop.style.left = Math.min(r.left, window.innerWidth - width - 8) + 'px';
    pop.style.width = width + 'px';
    // Si no cabe abajo, ábrelo hacia arriba.
    const below = window.innerHeight - r.bottom;
    if (below < 280 && r.top > below) { pop.style.top = ''; pop.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
    else { pop.style.bottom = ''; pop.style.top = (r.bottom + 4) + 'px'; }
    anchor.classList.add('open');
    const q = pop.querySelector('#svc-q'); q.value = '';
    fillPop('');
    setTimeout(() => q.focus(), 10);
  }

  function closePop(refocus) {
    if (!pop || !pop.classList.contains('open')) return;
    pop.classList.remove('open');
    A.$$('.svc-pick.open').forEach(b => b.classList.remove('open'));
    const idx = popIndex; popIndex = -1;
    if (refocus && idx >= 0) { const el = A.$(`.svc-pick[data-i="${idx}"]`); if (el) el.focus(); }
  }

  function choosePop(id) {
    const i = popIndex;
    closePop();
    applyService(i, id);
    // Tras elegir, salta al peso/cantidad de esa misma línea.
    setTimeout(() => {
      const row = A.$(`#lines tr:nth-child(${i + 1})`);
      const el = row && (row.querySelector('input[data-f="weight"], input[data-f="qty"]'));
      if (el) { el.focus(); el.select(); }
    }, 20);
  }

  function updateTotals() {
    const t = totals();
    A.$('#t-pieces').textContent = t.pieces;
    A.$('#t-weight').textContent = +t.weight.toFixed(2);
    A.$('#t-total').textContent = A.money(t.total);
    const pay = Number(A.$('#pay').value) || 0;
    A.$('#t-balance').textContent = A.money(Math.max(0, t.total - pay));
  }

  function bind() {
    A.$('#add-line').onclick = () => { st.items.push(blankItem()); renderLines(); updateTotals(); };
    A.$('#promised').onchange = e => st.promised = e.target.value;
    A.$('#notes').oninput = e => st.notes = e.target.value;
    A.$('#pay').oninput = updateTotals;
    A.wirePayMethod(root, 'pay-method');
    A.$$('[data-days]').forEach(b => b.onclick = () => { const d = new Date(); d.setDate(d.getDate() + (+b.dataset.days)); st.promised = A.localDate(d); A.$('#promised').value = st.promised; });
    A.$('#pay-all').onclick = () => { A.$('#pay').value = totals().total.toFixed(2); updateTotals(); };
    A.$('#save-only').onclick = () => save(false);
    A.$('#save-print').onclick = () => save(true);
  }

  async function save(print) {
    const t = totals();
    if (t.total <= 0) return A.toast('Agrega al menos una prenda con precio', 'err');
    const pay = Number(A.$('#pay').value) || 0;
    if (pay > t.total + 0.001) return A.toast('El abono no puede ser mayor al total', 'err');
    const body = {
      customer_id: st.customer ? st.customer.id : null,
      promised_at: st.promised ? new Date(st.promised + 'T18:00:00').toISOString() : null,
      notes: st.notes || null,
      items: st.items.map(it => ({ service_id: it.service_id, description: it.description, pricing_mode: it.pricing_mode, qty: Number(it.qty) || 0, weight: Number(it.weight) || 0, unit_price: Number(it.unit_price) || 0 })),
      payment: pay > 0 ? { amount: pay, method: A.readPayMethod(root, 'pay-method') } : null,
    };
    try {
      const order = await A.postJSON('/api/orders', body);
      A.toast(`Pedido ${order.folio} creado`, 'ok');
      if (print) await A.printTicket(order.id);
      if (window.refreshSidebar) window.refreshSidebar();
      render();
    } catch (e) { A.toast(e.message || 'No se pudo guardar', 'err'); }
  }

  return render;
})();
