'use strict';

// Corte de caja como sesión: abrir con fondo, mover efectivo, cerrar con
// conteo y cuadre, historial y PDF (CO5/CO6).
window.Views = window.Views || {};

window.Views.corte = (function () {
  const A = window.App;
  const MOVE = {
    refund:     { label: 'Devolución', icon: 'ti-arrow-back-up', sign: -1, color: 'var(--danger,#d33)' },
    withdrawal: { label: 'Retiro',     icon: 'ti-cash-banknote-off', sign: -1, color: 'var(--danger,#d33)' },
    expense:    { label: 'Gasto',      icon: 'ti-receipt-2', sign: -1, color: 'var(--danger,#d33)' },
    deposit:    { label: 'Ingreso',    icon: 'ti-cash-banknote', sign: 1, color: 'var(--ok,#0a0)' },
  };
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  // Tarjeta compacta de un método de cobro (efectivo/tarjeta/transferencia).
  const methodChip = (ic, label, value, strong) => `
    <div style="flex:1;min-width:150px;display:flex;align-items:center;gap:11px;padding:12px 14px;border:0.5px solid var(--border-secondary);border-radius:var(--radius-md);${strong ? 'background:var(--brand-light);border-color:var(--brand);' : ''}">
      <i class="ti ${ic}" style="font-size:23px;color:var(--brand);"></i>
      <div><div class="muted" style="font-size:12px;">${label}</div>
        <div style="font-size:19px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--text-primary);">${A.money(value)}</div></div>
    </div>`;

  // ---------- gráfica de barras SVG (sin librerías) ----------
  // items: [{ label, value, highlight?, ghost? }]
  function svgBarChart(items, opts = {}) {
    const fmt = opts.fmt || (v => v);
    const W = 600, H = 168, padL = 6, padR = 6, padT = 22, padB = 26;
    const plotH = H - padT - padB;
    const n = items.length || 1;
    const slot = (W - padL - padR) / n;
    const bw = Math.min(40, slot * 0.62);
    const max = Math.max(1, ...items.map(i => Math.max(i.value || 0, i.ghost || 0)));
    const y = v => padT + plotH * (1 - v / max);
    const baseY = padT + plotH;
    let s = '';
    items.forEach((it, i) => {
      const cx = padL + slot * i + slot / 2;
      const x = cx - bw / 2;
      if (it.ghost && it.ghost > (it.value || 0)) {
        const gy = y(it.ghost);
        s += `<rect x="${x.toFixed(1)}" y="${gy.toFixed(1)}" width="${bw.toFixed(1)}" height="${(baseY - gy).toFixed(1)}" rx="3" fill="var(--brand,#1487a8)" opacity="0.16"><title>Proyección: ${fmt(it.ghost)}</title></rect>`;
      }
      const by = y(it.value || 0);
      const color = it.highlight ? 'var(--brand,#1487a8)' : '#cfd8dc';
      s += `<rect x="${x.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${(baseY - by).toFixed(1)}" rx="3" fill="${color}"><title>${it.label}: ${fmt(it.value || 0)}</title></rect>`;
      if (it.highlight) s += `<text x="${cx.toFixed(1)}" y="${(by - 6).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--brand-dark,#0f5d77)">${fmt(it.value || 0)}</text>`;
      s += `<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="9.5" fill="#90a4ae">${it.label}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="xMidYMid meet" style="display:block;">${s}</svg>`;
  }

  // Tarjeta comparativa con variación porcentual.
  function cmpCard(title, current, prev, fmt, sub) {
    const delta = prev > 0 ? Math.round((current - prev) / prev * 100) : (current > 0 ? 100 : 0);
    const up = current >= prev;
    return `<div class="card" style="flex:1;min-width:190px;margin:0;">
      <div class="card-title">${title}</div>
      <div class="big-total" style="font-size:23px;color:var(--brand-dark);">${fmt(current)}</div>
      <div style="color:${up ? 'var(--ok,#0a9d55)' : 'var(--danger,#d33)'};font-weight:600;font-size:13px;margin-top:3px;">
        <i class="ti ti-${up ? 'trending-up' : 'trending-down'}"></i> ${delta > 0 ? '+' : ''}${delta}%
        <span class="muted" style="font-weight:400;"> ${sub}</span></div>
    </div>`;
  }

  // ---------- vista principal ----------
  async function render() {
    A.$('#view').innerHTML = `
      <div class="view-head"><h1 class="view-title"><i class="ti ti-cash"></i> Corte de caja</h1>
        <div id="cc-actions" class="toolbar" style="margin:0;"></div></div>
      <div id="cc-body"><div class="muted">Cargando…</div></div>`;
    await load();
  }

  async function load() {
    let data;
    try { data = await A.api('/api/cash-sessions/current'); }
    catch (e) { A.$('#cc-body').innerHTML = `<div class="card">No se pudo cargar el corte: ${A.esc(e.message)}</div>`; return; }
    if (data.session && data.session.status === 'open') renderOpen(data);
    else renderClosed(data);
  }

  // ---------- caja cerrada (abrir + historial) ----------
  async function renderClosed(data) {
    A.$('#cc-actions').innerHTML = `<button class="btn btn-primary" id="cc-open"><i class="ti ti-lock-open"></i> Abrir caja</button>`;
    A.$('#cc-open').onclick = () => openCajaModal(data.previous);
    A.$('#cc-body').innerHTML = `
      <div class="card" style="text-align:center;padding:30px;">
        <div style="font-size:42px;color:var(--brand,#1aa);"><i class="ti ti-lock"></i></div>
        <h3 style="margin:6px 0;">No hay una caja abierta</h3>
        <div class="muted">Abre la caja con el fondo inicial para empezar a registrar el turno.</div>
        ${data.previous ? `<div class="muted" style="margin-top:8px;">Último corte: #${data.previous.id} · ${data.previous.vendor} · cobrado ${A.money(data.previous.income.total)}</div>` : ''}
      </div>
      <div id="cc-analytics"></div>
      <div id="cc-history" style="margin-top:14px;"></div>`;
    analyticsPanel();
    loadHistory();
  }

  // ---------- caja abierta (tablero del turno) ----------
  function renderOpen(data) {
    const s = data.session;
    const mc = s.movements_cash || s.movements; // efectivo que realmente movió el cajón
    A.$('#cc-actions').innerHTML = `
      <button class="btn" id="cc-print"><i class="ti ti-printer"></i> Imprimir ticket</button>
      <button class="btn" id="cc-pdf"><i class="ti ti-file-type-pdf"></i> PDF</button>
      <button class="btn btn-primary" id="cc-close"><i class="ti ti-lock"></i> Cerrar caja</button>`;
    A.$('#cc-print').onclick = () => A.printCorte(s.id);
    A.$('#cc-pdf').onclick = () => A.openCortePdf(s.id);
    A.$('#cc-close').onclick = () => closeCajaModal(s);

    const kpi = (ic, n, l, cls) => `<div class="kpi ${cls || ''}"><div class="kpi-ic"><i class="ti ${ic}"></i></div><div class="n">${n}</div><div class="l">${l}</div></div>`;
    const movRows = (data.movements || []).map(m => {
      const meta = MOVE[m.type] || { label: m.type, sign: -1, color: '#888' };
      const method = m.method && m.method !== 'cash' ? ` <span class="muted" style="font-size:11px;">· ${A.payLabel(m.method)}</span>` : '';
      return `<tr><td>${meta.label}${method}</td><td>${m.order_folio ? 'Folio ' + A.esc(m.order_folio) : (m.note ? A.esc(m.note) : '—')}</td>
        <td class="r" style="color:${meta.color}">${meta.sign < 0 ? '−' : '+'} ${A.money(m.amount)}</td></tr>`;
    }).join('') || '<tr class="empty-row"><td colspan="3">Sin movimientos</td></tr>';

    A.$('#cc-body').innerHTML = `
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div><span class="pill pill-ready"><i class="ti ti-lock-open"></i> Caja abierta</span>
          <strong style="margin-left:8px;">${A.esc(s.vendor)}</strong>
          <span class="muted"> · abrió ${A.fdate(s.opened_at)} ${new Date(s.opened_at).toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'})}</span></div>
        <div class="toolbar" style="margin:0;gap:6px;">
          ${Object.keys(MOVE).map(t => `<button class="btn btn-mini" data-mov="${t}"><i class="ti ${MOVE[t].icon}"></i> ${MOVE[t].label}</button>`).join('')}
        </div>
      </div>

      <div class="grid" style="margin-top:14px;">
        ${kpi('ti-wallet', A.money(s.opening_cash), 'Fondo inicial')}
        ${kpi('ti-cash', A.money(s.income.total), `Cobrado · ${s.payments_count || 0} pagos`)}
        ${kpi('ti-coins', A.money(s.expected_cash), 'Efectivo esperado')}
        ${kpi('ti-inbox', s.orders_received, `Recibidos · ${s.pieces_received} pzas`)}
        ${kpi('ti-alert-triangle', A.money(s.pending_generated), 'Saldos generados', s.pending_generated > 0 ? 'alert' : '')}
      </div>

      <div class="card" style="margin-top:14px;">
        <div class="card-title">Cobros por método</div>
        <div class="row" style="gap:12px;flex-wrap:wrap;">
          ${methodChip('ti-cash', 'Efectivo', s.income.cash)}
          ${methodChip('ti-credit-card', 'Tarjeta', s.income.card)}
          ${methodChip('ti-arrows-exchange', 'Transferencia', s.income.transfer)}
          ${methodChip('ti-coins', 'Total cobrado', s.income.total, true)}
        </div>
        <div class="muted" style="font-size:12px;margin-top:10px;"><i class="ti ti-info-circle"></i> Solo el efectivo se cuenta en el cajón; tarjeta y transferencia se registran como venta pero no afectan el dinero del corte.</div>
      </div>

      <div class="row" style="gap:14px;align-items:flex-start;flex-wrap:wrap;margin-top:14px;">
        <div class="card" style="flex:1;min-width:320px;">
          <div class="card-title">Resumen de efectivo</div>
          <table class="data-table">
            <tbody>
              <tr><td>Fondo inicial</td><td class="r sub">${A.money(s.opening_cash)}</td></tr>
              <tr><td>+ Cobrado en efectivo</td><td class="r sub">${A.money(s.income.cash)}</td></tr>
              <tr><td>+ Ingresos extra</td><td class="r sub">${A.money(mc.deposit)}</td></tr>
              <tr><td>− Devoluciones</td><td class="r sub">${A.money(mc.refund)}</td></tr>
              <tr><td>− Retiros</td><td class="r sub">${A.money(mc.withdrawal)}</td></tr>
              <tr><td>− Gastos</td><td class="r sub">${A.money(mc.expense)}</td></tr>
            </tbody>
            <tfoot><tr><td><strong>Dinero del corte (esperado)</strong></td><td class="r sub"><strong>${A.money(s.expected_cash)}</strong></td></tr></tfoot>
          </table>
          <div class="muted" style="font-size:11.5px;margin-top:8px;">Solo movimientos en efectivo. </div>
        </div>
        <div class="card" style="flex:1.4;min-width:340px;">
          <div class="card-title">Movimientos de efectivo</div>
          <table class="data-table"><thead><tr><th>Tipo</th><th>Referencia</th><th class="r">Monto</th></tr></thead>
            <tbody>${movRows}</tbody></table>
        </div>
      </div>

      <div class="card" style="margin-top:14px;" id="cc-chart"></div>
      <div id="cc-analytics" style="margin-top:14px;"></div>
      <div id="cc-history" style="margin-top:14px;"></div>`;

    A.$$('#cc-body [data-mov]').forEach(b => b.onclick = () => movementModal(s, b.dataset.mov));
    A.$('#cc-chart').innerHTML = projectionChart(s, data.previous);
    analyticsPanel();
    loadHistory();
  }

  // ---------- gráfica de proyección vs corte anterior ----------
  function projectionChart(cur, prev) {
    const metrics = [
      { k: 'Cobrado', cur: cur.income.total, prev: prev ? prev.income.total : 0, money: true },
      { k: 'Efectivo esperado', cur: cur.expected_cash, prev: prev ? prev.expected_cash : 0, money: true },
      { k: 'Pedidos', cur: cur.orders_received, prev: prev ? prev.orders_received : 0, money: false },
    ];
    if (!prev) return `<div class="card-title">Proyección</div><div class="muted">Aún no hay un corte anterior para comparar. Esta será tu referencia base.</div>`;
    const bar = (label, value, max, color) => {
      const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 2;
      return `<div style="display:flex;align-items:center;gap:8px;margin:3px 0;">
        <span style="width:70px;font-size:12px;color:var(--muted,#888);">${label}</span>
        <div style="flex:1;background:var(--bg-secondary,#f0f0f0);border-radius:6px;height:16px;overflow:hidden;">
          <div style="width:${w}%;height:100%;background:${color};"></div></div>
        <span style="width:90px;text-align:right;font-size:12px;">${value}</span></div>`;
    };
    const rows = metrics.map(m => {
      const max = Math.max(m.cur, m.prev, 1);
      const fmt = (v) => m.money ? A.money(v) : String(v);
      const delta = m.prev > 0 ? Math.round(((m.cur - m.prev) / m.prev) * 100) : (m.cur > 0 ? 100 : 0);
      const up = m.cur >= m.prev;
      return `<div style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:3px;">
          <strong>${m.k}</strong>
          <span style="color:${up ? 'var(--ok,#0a0)' : 'var(--danger,#d33)'};font-weight:600;">
            <i class="ti ti-${up ? 'trending-up' : 'trending-down'}"></i> ${delta > 0 ? '+' : ''}${delta}%</span>
        </div>
        ${bar('Anterior', '', max, '#c9c9c9').replace('></span>', `>${fmt(m.prev)}</span>`)}
        ${bar('Actual', '', max, 'var(--brand,#1aa)').replace('></span>', `>${fmt(m.cur)}</span>`)}
      </div>`;
    }).join('');
    return `<div class="card-title">Turno en curso vs corte anterior (#${prev.id})</div>${rows}`;
  }

  // ---------- panel de análisis: comparativas + tendencias ----------
  async function analyticsPanel() {
    const host = A.$('#cc-analytics'); if (!host) return;
    let d; try { d = await A.api('/api/cash-sessions/analytics'); } catch { return; }
    const monthly = d.monthly || [];
    const hasData = monthly.some(m => m.cobrado > 0) || (d.sessions || []).length > 0;
    if (!hasData) { host.innerHTML = `<div class="card"><div class="card-title">Análisis</div><div class="muted">Aún no hay ventas suficientes para mostrar tendencias. Conforme cierres cortes, aquí verás comparativas y gráficas.</div></div>`; return; }

    const last12 = monthly.slice(-12);
    const cur = monthly[monthly.length - 1] || { cobrado: 0, ym: '' };
    const prevMonth = monthly[monthly.length - 2] || { cobrado: 0 };

    // Proyección de fin de mes al ritmo actual (con fecha local).
    const now = new Date();
    const dayOfMonth = now.getDate();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const projection = dayOfMonth > 0 ? +(cur.cobrado / dayOfMonth * daysInMonth).toFixed(2) : cur.cobrado;

    // Año en curso a la fecha vs mismo periodo del año anterior.
    const cy = now.getFullYear(), cm = now.getMonth() + 1;
    const inYTD = (m, year) => { const [y, mo] = m.ym.split('-').map(Number); return y === year && mo <= cm; };
    const ytd = monthly.filter(m => inYTD(m, cy)).reduce((s, m) => s + m.cobrado, 0);
    const prevYtd = monthly.filter(m => inYTD(m, cy - 1)).reduce((s, m) => s + m.cobrado, 0);

    const monthItems = last12.map((m, i) => {
      const [y, mo] = m.ym.split('-').map(Number);
      const isCur = i === last12.length - 1;
      return { label: MES[mo - 1] + (mo === 1 || isCur ? ` '${String(y).slice(2)}` : ''), value: m.cobrado, highlight: isCur, ghost: isCur ? projection : 0 };
    });
    const sessItems = (d.sessions || []).map((s, i, arr) => ({ label: '#' + s.id, value: s.cobrado || 0, highlight: i === arr.length - 1 }));

    host.innerHTML = `
      <div class="row" style="gap:14px;flex-wrap:wrap;">
        ${cmpCard('Este mes', cur.cobrado, prevMonth.cobrado, A.money, 'vs mes anterior')}
        ${cmpCard('Proyección fin de mes', projection, prevMonth.cobrado, A.money, 'al ritmo actual')}
        ${cmpCard('Año en curso', ytd, prevYtd, A.money, 'vs año anterior (a la fecha)')}
      </div>
      <div class="card" style="margin-top:14px;">
        <div class="card-title">Ventas por mes (últimos 12) <span class="muted" style="text-transform:none;font-weight:400;">· barra clara = proyección del mes en curso</span></div>
        ${svgBarChart(monthItems, { fmt: A.money })}
      </div>
      ${sessItems.length > 1 ? `<div class="card" style="margin-top:14px;">
        <div class="card-title">Cobrado por corte (últimos ${sessItems.length})</div>
        ${svgBarChart(sessItems, { fmt: A.money })}
      </div>` : ''}`;
  }

  // ---------- modal: abrir caja ----------
  // El dinero inicial se arrastra del corte anterior (su dinero contado al cerrar)
  // y queda editable, por si se hizo un retiro o se agregó fondo entre turnos.
  function openCajaModal(previous) {
    const carry = previous && previous.counted_cash != null ? Number(previous.counted_cash) : 0;
    const m = A.modal({
      title: 'Abrir caja', width: 460,
      bodyHtml: `
        <div class="field"><label>Vendedor que abre *</label><input class="input" id="oc-vendor" placeholder="Nombre del cajero"></div>
        <div class="field" style="margin-top:14px;"><label>Dinero actual en caja (fondo inicial)</label>
          <input class="input amount-input" id="oc-cash" type="number" min="0" step="0.01" value="${carry ? carry.toFixed(2) : ''}" placeholder="0.00"></div>
        ${previous ? `<div class="muted" style="margin-top:8px;font-size:12.5px;"><i class="ti ti-arrow-back-up"></i> Traído del corte anterior (#${previous.id}: <strong>${A.money(carry)}</strong>). Edítalo si el dinero real es otro.</div>` : ''}
        <div class="field" style="margin-top:14px;"><label>Observaciones (opcional)</label><input class="input" id="oc-notes"></div>`,
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: 'Abrir caja', kind: 'primary', icon: 'ti-lock-open', onClick: async (close, root) => {
          const vendor = A.$('#oc-vendor', root).value.trim();
          if (!vendor) return A.toast('Indica el vendedor', 'err');
          const opening_cash = Number(A.$('#oc-cash', root).value) || 0;
          try {
            await A.postJSON('/api/cash-sessions/open', { vendor, opening_cash, notes: A.$('#oc-notes', root).value.trim() });
            A.toast('Caja abierta', 'ok'); close(); load();
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
    setTimeout(() => { const v = A.$('#oc-vendor', m.el); if (v) v.focus(); }, 60);
  }

  // ---------- modal: cerrar caja ----------
  function closeCajaModal(s) {
    const m = A.modal({
      title: `Cerrar caja — ${s.vendor}`, width: 460,
      bodyHtml: `
        <div class="card" style="background:var(--bg-secondary);margin:0 0 14px;">
          <div class="row" style="justify-content:space-between;"><span>Dinero del corte (esperado)</span><strong>${A.money(s.expected_cash)}</strong></div>
          <div class="muted" style="font-size:12px;">Fondo ${A.money(s.opening_cash)} + cobros en efectivo − devoluciones/retiros/gastos.</div>
        </div>
        <div class="field"><label>Dinero actual en caja — cuéntalo y escríbelo</label>
          <input class="input amount-input" id="cc-counted" type="number" min="0" step="0.01" placeholder="0.00"></div>
        <div class="card" id="cc-diff" style="margin:12px 0 0;text-align:center;"></div>
        <div class="field" style="margin-top:14px;"><label>Observaciones de cierre (opcional)</label><input class="input" id="cc-cnotes"></div>`,
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: 'Cerrar caja', kind: 'primary', icon: 'ti-lock', onClick: async (close, root) => {
          const closing_cash_counted = Number(A.$('#cc-counted', root).value) || 0;
          try {
            await A.postJSON(`/api/cash-sessions/${s.id}/close`, { closing_cash_counted, closing_notes: A.$('#cc-cnotes', root).value.trim() });
            A.toast('Caja cerrada', 'ok'); close();
            A.openCortePdf(s.id); // ofrece el comprobante
            load();
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
    const inp = A.$('#cc-counted', m.el), box = A.$('#cc-diff', m.el);
    const upd = () => {
      const counted = Number(inp.value) || 0;
      const diff = counted - s.expected_cash;
      const lbl = Math.abs(diff) < 0.005 ? 'Cuadra exacto' : diff > 0 ? 'Sobrante' : 'Faltante';
      const color = Math.abs(diff) < 0.005 ? 'var(--pos)' : diff < 0 ? 'var(--neg)' : 'var(--warn)';
      box.innerHTML = `<div class="muted">Actual ${A.money(counted)} · Corte ${A.money(s.expected_cash)}</div>
        <div style="font-size:22px;font-weight:700;color:${color};margin-top:4px;">${lbl}: ${A.money(diff)}</div>`;
    };
    inp.oninput = upd; upd();
    setTimeout(() => inp.focus(), 60);
  }

  // ---------- modal: movimiento de efectivo ----------
  function movementModal(s, type) {
    const meta = MOVE[type];
    const inOut = meta.sign < 0 ? 'Sale' : 'Entra';
    const m = A.modal({
      title: meta.label, width: 440,
      bodyHtml: `
        <div class="field"><label>Monto *</label><input class="input amount-input" id="mv-amount" type="number" min="0" step="0.01" placeholder="0.00"></div>
        <div class="field" style="margin-top:12px;"><label>Método</label>${A.payMethodField('mv-method', 'cash')}</div>
        <div class="field" style="margin-top:12px;"><label>Concepto / nota</label><input class="input" id="mv-note" placeholder="${type === 'expense' ? 'ej. detergente' : 'opcional'}"></div>
        <div class="muted" id="mv-hint" style="font-size:12px;margin-top:8px;"><i class="ti ti-info-circle"></i> ${inOut} efectivo del cajón.</div>`,
      footButtons: [
        { label: 'Cancelar', onClick: (c) => c() },
        { label: meta.label, kind: 'primary', icon: meta.icon, onClick: async (close, root) => {
          const amount = Number(A.$('#mv-amount', root).value) || 0;
          if (amount <= 0) return A.toast('Monto inválido', 'err');
          const body = { type, amount, method: A.readPayMethod(root, 'mv-method'), note: A.$('#mv-note', root).value.trim() };
          try {
            await A.postJSON(`/api/cash-sessions/${s.id}/movements`, body);
            // Solo el efectivo mueve dinero del cajón: ábrelo para meter/sacar.
            if (body.method === 'cash') A.kickDrawer();
            A.toast(meta.label + ' registrado', 'ok'); close(); load();
          } catch (e) { A.toast(e.message, 'err'); }
        } },
      ],
    });
    A.wirePayMethod(m.el, 'mv-method');
    A.$('.seg[data-seg="mv-method"]', m.el).addEventListener('seg-change', (e) => {
      A.$('#mv-hint', m.el).innerHTML = e.detail === 'cash'
        ? `<i class="ti ti-info-circle"></i> ${inOut} efectivo del cajón.`
        : `<i class="ti ti-info-circle"></i> ${A.payLabel(e.detail)}: se registra pero no afecta el efectivo del cajón.`;
    });
    setTimeout(() => { const a = A.$('#mv-amount', m.el); if (a) a.focus(); }, 60);
  }

  // ---------- historial de cortes ----------
  async function loadHistory() {
    const host = A.$('#cc-history'); if (!host) return;
    let list; try { list = await A.api('/api/cash-sessions?limit=60'); } catch { return; }
    if (!list.length) { host.innerHTML = `<div class="card"><div class="card-title">Historial de cortes</div><div class="muted">Aún no hay cortes cerrados.</div></div>`; return; }
    host.innerHTML = `
      <div class="card"><div class="card-title">Historial de cortes</div>
      <table class="data-table"><thead><tr><th>#</th><th>Vendedor</th><th>Cierre</th><th class="r">Cobrado</th><th class="r">Diferencia</th><th></th></tr></thead>
      <tbody>${list.map(h => {
        const diff = Number(h.difference) || 0;
        const dc = Math.abs(diff) < 0.005 ? 'var(--ok,#0a0)' : diff < 0 ? 'var(--danger,#d33)' : 'var(--warn,#c80)';
        return `<tr class="clickable" data-id="${h.id}">
          <td><strong>${h.id}</strong></td><td>${A.esc(h.vendor)}</td><td>${A.fdate(h.closed_at)}</td>
          <td class="r sub">${A.money(h.income.total)}</td>
          <td class="r" style="color:${dc}">${A.money(diff)}</td>
          <td class="r" style="white-space:nowrap;">
            <button class="btn btn-mini" data-print="${h.id}" title="Imprimir ticket"><i class="ti ti-printer"></i></button>
            <button class="btn btn-mini" data-pdf="${h.id}" title="Descargar PDF"><i class="ti ti-file-type-pdf"></i></button></td></tr>`;
      }).join('')}</tbody></table></div>`;
    A.$$('#cc-history tr[data-id]').forEach(tr => tr.onclick = (e) => { if (e.target.closest('[data-pdf],[data-print]')) return; historyDetail(tr.dataset.id); });
    A.$$('#cc-history [data-pdf]').forEach(b => b.onclick = (e) => { e.stopPropagation(); A.openCortePdf(b.dataset.pdf); });
    A.$$('#cc-history [data-print]').forEach(b => b.onclick = (e) => { e.stopPropagation(); A.printCorte(b.dataset.print); });
  }

  async function historyDetail(id) {
    const d = await A.api('/api/cash-sessions/' + id);
    const s = d.session;
    const diff = Number(s.difference) || 0;
    const dc = Math.abs(diff) < 0.005 ? 'var(--ok,#0a0)' : diff < 0 ? 'var(--danger,#d33)' : 'var(--warn,#c80)';
    const movRows = (d.movements || []).map(m => {
      const meta = MOVE[m.type] || { label: m.type, sign: -1 };
      return `<tr><td>${meta.label}</td><td>${m.order_folio ? 'Folio ' + A.esc(m.order_folio) : A.esc(m.note || '—')}</td><td class="r">${A.money(m.amount)}</td></tr>`;
    }).join('') || '<tr class="empty-row"><td colspan="3">Sin movimientos</td></tr>';
    A.modal({
      title: `Corte #${s.id} · ${s.vendor}`, width: 600,
      bodyHtml: `
        <div class="muted">Abrió ${A.fdate(s.opened_at)} · Cerró ${A.fdate(s.closed_at)}</div>
        <div class="grid" style="margin:12px 0;">
          <div class="kpi"><div class="n">${A.money(s.income.total)}</div><div class="l">Cobrado</div></div>
          <div class="kpi"><div class="n">${A.money(s.expected_cash)}</div><div class="l">Esperado</div></div>
          <div class="kpi"><div class="n">${A.money(s.counted_cash)}</div><div class="l">Contado</div></div>
          <div class="kpi"><div class="n" style="color:${dc}">${A.money(diff)}</div><div class="l">Diferencia</div></div>
        </div>
        <table class="data-table"><tbody>
          <tr><td>Fondo inicial (dinero al abrir)</td><td class="r sub">${A.money(s.opening_cash)}</td></tr>
          <tr><td>Cobrado en efectivo</td><td class="r sub">${A.money(s.income.cash)}</td></tr>
          <tr><td>Cobrado con tarjeta</td><td class="r sub">${A.money(s.income.card)}</td></tr>
          <tr><td>Cobrado por transferencia</td><td class="r sub">${A.money(s.income.transfer)}</td></tr>
          <tr><td>Pedidos recibidos / piezas</td><td class="r sub">${s.orders_received} / ${s.pieces_received}</td></tr>
          <tr><td>Saldos generados</td><td class="r sub">${A.money(s.pending_generated)}</td></tr>
        </tbody></table>
        <div class="card-title" style="margin-top:12px;">Movimientos</div>
        <table class="data-table"><thead><tr><th>Tipo</th><th>Referencia</th><th class="r">Monto</th></tr></thead><tbody>${movRows}</tbody></table>`,
      footButtons: [
        { label: 'Imprimir ticket', icon: 'ti-printer', onClick: () => A.printCorte(s.id) },
        { label: 'Descargar PDF', kind: 'primary', icon: 'ti-file-type-pdf', onClick: () => A.openCortePdf(s.id) },
      ],
    });
  }

  return render;
})();
