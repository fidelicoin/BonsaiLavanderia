'use strict';

// Helpers compartidos de la SPA, expuestos en window.App.
window.App = (function () {
  let prefs = { currency_symbol: '$', printer_width: '80', business_name: 'Mi Lavandería' };
  // Entorno de impresión del servidor (plataforma + si puede imprimir RAW).
  let printEnv = { platform: '', os_label: '—', server_raw: false, raw_method: 'none' };

  // ¿Corremos dentro de la app de escritorio (Electron)?
  const isDesktop = () => !!(window.bonsai && window.bonsai.isElectron);

  // ¿Mac? Se usa para los atajos de teclado: en Mac el modificador es ⌘ (metaKey),
  // en Windows/Linux es Ctrl. Detección síncrona (no depende del servidor) para que
  // los atajos y su rótulo visual estén listos desde el primer render.
  const isMac = (() => {
    const p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(p);
  })();

  const api = (p, opts) => fetch(p, opts).then(async r => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Error'), { data, status: r.status });
    return data;
  });
  const postJSON = (p, body, method = 'POST') =>
    api(p, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const money = (n) => `${prefs.currency_symbol}${(Number(n) || 0).toFixed(2)}`;
  const fdate = (iso) => iso ? new Date(iso).toLocaleDateString('es-MX', { day:'2-digit', month:'2-digit', year:'numeric' }) : '—';
  // Fecha local YYYY-MM-DD (para inputs type=date). NO usar toISOString: eso
  // da la fecha en UTC y en México (UTC-6) por la tarde ya cae al día siguiente.
  const localDate = (d = new Date()) => {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };

  // ---- Métodos de pago (efectivo / tarjeta / transferencia) ----
  const PAY_METHODS = [
    { v: 'cash', label: 'Efectivo', icon: 'ti-cash' },
    { v: 'card', label: 'Tarjeta', icon: 'ti-credit-card' },
    { v: 'transfer', label: 'Transferencia', icon: 'ti-arrows-exchange' },
  ];
  const payLabel = (v) => (PAY_METHODS.find(m => m.v === v) || { label: v }).label;
  // Control segmentado táctil para elegir método de pago.
  function payMethodField(id, selected = 'cash') {
    return `<div class="seg" data-seg="${id}">` + PAY_METHODS.map(m =>
      `<button type="button" class="seg-btn${m.v === selected ? ' active' : ''}" data-val="${m.v}"><i class="ti ${m.icon}"></i> ${m.label}</button>`
    ).join('') + `</div>`;
  }
  function wirePayMethod(root, id) {
    const seg = (root || document).querySelector(`.seg[data-seg="${id}"]`);
    if (!seg) return;
    seg.querySelectorAll('.seg-btn').forEach(b => b.onclick = () => {
      seg.querySelectorAll('.seg-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      seg.dispatchEvent(new CustomEvent('seg-change', { detail: b.dataset.val }));
    });
  }
  function readPayMethod(root, id) {
    const a = (root || document).querySelector(`.seg[data-seg="${id}"] .seg-btn.active`);
    return a ? a.dataset.val : 'cash';
  }

  const STATUS_LABEL = { received: 'Recibida', in_process: 'En proceso', ready: 'Lista', delivered: 'Entregada', cancelled: 'Cancelada' };
  const STATUS_PILL = { received: 'pill-received', in_process: 'pill-process', ready: 'pill-ready', delivered: 'pill-delivered', cancelled: 'pill-cancelled' };
  const STATUS_ICON = { received: 'ti-inbox', in_process: 'ti-wash-machine', ready: 'ti-checks', delivered: 'ti-circle-check', cancelled: 'ti-ban' };
  function statusPill(o) {
    const overdue = o.status !== 'delivered' && o.promised_at && new Date(o.promised_at) < new Date();
    if (overdue) return `<span class="pill pill-overdue"><i class="ti ti-clock-exclamation"></i>Atrasada</span>`;
    return `<span class="pill ${STATUS_PILL[o.status] || ''}"><i class="ti ${STATUS_ICON[o.status] || 'ti-point'}"></i>${STATUS_LABEL[o.status] || o.status}</span>`;
  }

  // Toast estilo Bonsai (esquina inferior, ícono Tabler, animación).
  function toast(msg, kind = '') {
    const k = ({ ok: 'success', success: 'success', err: 'error', error: 'error', warn: 'warn' })[kind] || 'info';
    const icon = { success: 'ti-circle-check', error: 'ti-alert-circle', warn: 'ti-alert-triangle', info: 'ti-info-circle' }[k];
    const root = document.getElementById('toast');
    const t = el(`<div class="toast-item toast-${k}"><i class="ti ${icon}"></i><span>${esc(msg)}</span></div>`);
    root.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 200); }, 3000);
  }

  // Modal estilo Bonsai. opts: { title, bodyHtml, width, onMount(modalEl, close), footButtons:[{label,kind,icon,onClick(close)}] }
  function modal(opts) {
    const root = document.getElementById('modal-root');
    const overlay = el(`<div class="modal-overlay"></div>`);
    const foot = (opts.footButtons || []).map((b, i) => {
      const cls = b.kind === 'primary' ? 'btn btn-primary' : b.kind === 'danger' ? 'btn btn-danger' : 'btn btn-ghost';
      return `<button class="${cls}" data-i="${i}">${b.icon ? `<i class="ti ${b.icon}"></i>` : ''}${esc(b.label)}</button>`;
    }).join('');
    overlay.innerHTML = `
      <div class="modal" style="width:${opts.width || 560}px" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h3 class="modal-title">${esc(opts.title || '')}</h3>
          <button class="btn-icon modal-close" title="Cerrar (Esc)"><i class="ti ti-x"></i></button>
        </div>
        <div class="modal-body">${opts.bodyHtml || ''}</div>
        ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
      </div>`;
    root.appendChild(overlay);
    const m = overlay.querySelector('.modal');
    const close = () => { overlay.classList.add('closing'); setTimeout(() => overlay.remove(), 120); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    m.querySelector('.modal-close').addEventListener('click', close);
    $$('.modal-foot button', m).forEach(btn => btn.addEventListener('click', () => (opts.footButtons[+btn.dataset.i].onClick || close)(close, m)));
    requestAnimationFrame(() => { overlay.classList.add('open'); const f = m.querySelector('input, textarea, select'); if (f && opts.autofocus !== false) f.focus(); });
    if (opts.onMount) opts.onMount(m, close);
    return { el: m, close };
  }

  // ¿Abrir el cajón en este ticket? Solo si está activado en Preferencias, es un
  // cobro real (alta de venta o entrega, no una reimpresión) y es el ticket del
  // cliente o de entrega. La copia "interno" no abre el cajón para no pulsarlo
  // dos veces por venta.
  function wantsDrawer(mode, cobro) {
    return cobro && prefs.open_drawer !== false && (mode === 'ticket' || mode === 'delivery');
  }

  // Abre el cajón de dinero sin imprimir (para ingresos/egresos en efectivo).
  // Requiere impresora térmica en modo ESC/POS; en otros modos no hace nada.
  async function kickDrawer() {
    if (prefs.open_drawer === false) return;
    if ((prefs.print_mode || 'escpos') !== 'escpos') return;
    const opts = { deviceName: prefs.printer_name || '' };
    try {
      if (isDesktop() && window.bonsai && window.bonsai.openDrawer) await window.bonsai.openDrawer(opts);
      else if (!isDesktop() && printEnv.server_raw) await postJSON('/api/print/drawer', { opts });
    } catch (e) { /* el cajón es secundario: no interrumpir el flujo si falla */ }
  }

  // Imprime el ticket de una orden en una ventana de impresión (miniprinter).
  // En la entrada/reimpresión (mode 'ticket') salen DOS tickets: el del cliente
  // y la copia "CONTROL INTERNO" que se queda con la ropa para identificarla.
  // cobro = true cuando se acaba de cobrar (alta de venta o entrega): solo en ese
  // caso se abre el cajón. Las reimpresiones pasan cobro = false.
  async function printTicket(orderId, mode = 'ticket', cobro = true) {
    const t = await api(`/api/orders/${orderId}/ticket`);
    const modes = mode === 'ticket' ? ['ticket', 'interno'] : [mode];
    const okMsg = modes.length > 1 ? 'Tickets impresos (cliente + interno)' : 'Ticket impreso';

    // Vía recomendada en Windows: ESC/POS directo por Electron (QR nativo + corte).
    if (isDesktop() && (prefs.print_mode || 'escpos') === 'escpos') {
      for (const m of modes) {
        const r = await window.bonsai.printEscpos(t, { deviceName: prefs.printer_name || '', width: prefs.printer_width, mode: m, openDrawer: wantsDrawer(m, cobro) });
        if (!r || !r.ok) { toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err'); return; }
      }
      toast(okMsg, 'ok');
      return;
    }

    // Modo navegador en macOS/Linux: el servidor imprime ESC/POS por CUPS.
    if (!isDesktop() && printEnv.server_raw && (prefs.print_mode || 'escpos') === 'escpos') {
      try {
        for (const m of modes) {
          const r = await postJSON('/api/print/escpos', { ticket: t, opts: { deviceName: prefs.printer_name || '', width: prefs.printer_width, mode: m, openDrawer: wantsDrawer(m, cobro) } });
          if (!r || !r.ok) { toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err'); return; }
        }
        toast(okMsg, 'ok');
      } catch (e) { toast('No se pudo imprimir: ' + (e.message || e), 'err'); }
      return;
    }

    const w = parseInt(prefs.printer_width, 10) === 58 ? 58 : 80;
    const mm = w === 58 ? '54mm' : '76mm';
    const bodies = modes.map(m => ticketBody(t, m)).join('<div class="pb"></div>');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @page{size:${mm} auto;margin:2mm;} body{width:${mm};font-family:'Courier New',monospace;font-size:11px;color:#000;margin:0;}
      h2{font-size:14px;text-align:center;margin:2px 0;} .c{text-align:center;} .r{text-align:right;}
      table{width:100%;border-collapse:collapse;} td{padding:1px 0;vertical-align:top;} small{font-size:9px;color:#000;}
      .hr{border-top:1px dashed #000;margin:4px 0;} .big{font-size:14px;font-weight:bold;} img{display:block;margin:4px auto;}
      .pb{page-break-after:always;}
    </style></head><body>${bodies}</body></html>`;

    return sendToPrinter(html);
  }

  // Cuerpo HTML de un ticket según el modo: 'ticket' (cliente), 'delivery'
  // (comprobante de entrega) o 'interno' (CONTROL INTERNO, sin importes).
  function ticketBody(t, mode) {
    const interno = mode === 'interno';
    const title = mode === 'delivery' ? 'COMPROBANTE DE ENTREGA' : interno ? 'CONTROL INTERNO' : 'FOLIO ' + esc(t.folio);
    const lines = t.items.map(it => {
      if (interno) {
        const qtyTxt = it.pricing_mode === 'por_kilo' ? `${it.weight} kg` : `${it.qty} ×`;
        return `<tr><td colspan="2">${esc(qtyTxt)} ${esc(it.description || '')}</td></tr>`;
      }
      const qtyTxt = it.pricing_mode === 'por_kilo' ? `${it.weight} kg` : `${it.qty}`;
      return `<tr><td>${esc(it.description || '')}<br><small>${qtyTxt} × ${money(it.unit_price)}</small></td><td class="r">${money(it.subtotal)}</td></tr>`;
    }).join('');
    return `
      <h2>${esc(t.business.name)}</h2>
      ${t.business.address ? `<div class="c">${esc(t.business.address)}</div>` : ''}
      ${t.business.phone ? `<div class="c">Tel: ${esc(t.business.phone)}</div>` : ''}
      <div class="hr"></div>
      <div class="big c">${title}</div>
      ${interno ? `<div class="big c">FOLIO ${esc(t.folio)}</div>` : ''}
      ${t.qr_data_url ? `<img src="${t.qr_data_url}" width="120" height="120" alt="QR">` : ''}
      <div class="c"><small>Escanee este QR para ${interno ? 'localizar' : 'recoger'}</small></div>
      <div class="hr"></div>
      <div>Cliente: ${esc(t.customer ? t.customer.name : 'Mostrador')}</div>
      ${interno && t.customer && t.customer.phone ? `<div>Tel: ${esc(t.customer.phone)}</div>` : ''}
      <div>Entrada: ${fdate(t.received_at)}</div>
      <div>Entrega: ${fdate(t.promised_at)}</div>
      <div>Piezas: ${t.pieces_count}${t.total_weight ? ' · Peso: ' + t.total_weight + ' kg' : ''}</div>
      <div class="hr"></div>
      <table>${lines}</table>
      <div class="hr"></div>
      ${interno ? '' : `<table>
        <tr><td>Total</td><td class="r big">${money(t.total)}</td></tr>
        <tr><td>Pagado</td><td class="r">${money(t.advance)}</td></tr>
        <tr><td>Saldo</td><td class="r big">${money(t.balance)}</td></tr>
      </table>
      <div class="hr"></div>`}
      ${t.notes ? `<div style="text-align:left"><strong>Observaciones:</strong> ${esc(t.notes)}</div><div class="hr"></div>` : ''}
      ${interno ? `<div class="c"><small>*** USO INTERNO · NO ENTREGAR ***</small></div>` : (t.business.legend ? `<div class="c"><small>${esc(t.business.legend)}</small></div>` : '')}`;
  }

  // Envía HTML a la miniprinter: directo y silencioso en Electron, o vía
  // diálogo del sistema como fallback en navegador.
  async function sendToPrinter(html) {
    if (window.bonsai && window.bonsai.isElectron) {
      const r = await window.bonsai.printTicket(html, { deviceName: prefs.printer_name || '' });
      if (!r || !r.ok) toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err');
      else toast('Ticket enviado a la impresora', 'ok');
      return;
    }
    let frame = document.getElementById('print-frame');
    if (frame) frame.remove();
    frame = el(`<iframe id="print-frame" style="position:fixed;right:0;bottom:0;width:0;height:0;border:0;"></iframe>`);
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open(); doc.write(html); doc.close();
    frame.contentWindow.focus();
    setTimeout(() => { try { frame.contentWindow.print(); } catch (e) {} }, 250);
  }

  // Ticket de prueba para configurar/validar la impresora.
  async function printTicketTest() {
    if (isDesktop() && (prefs.print_mode || 'escpos') === 'escpos') {
      const r = await window.bonsai.printEscposTest({ deviceName: prefs.printer_name || '', width: prefs.printer_width, business: prefs.business_name });
      if (!r || !r.ok) toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err');
      else toast('Prueba enviada a la impresora', 'ok');
      return;
    }

    // Modo navegador en macOS/Linux: prueba ESC/POS por CUPS.
    if (!isDesktop() && printEnv.server_raw && (prefs.print_mode || 'escpos') === 'escpos') {
      try {
        const r = await postJSON('/api/print/escpos-test', { opts: { deviceName: prefs.printer_name || '', width: prefs.printer_width, business: prefs.business_name } });
        if (!r || !r.ok) toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err');
        else toast('Prueba enviada a la impresora', 'ok');
      } catch (e) { toast('No se pudo imprimir: ' + (e.message || e), 'err'); }
      return;
    }
    const w = parseInt(prefs.printer_width, 10) === 58 ? '54mm' : '76mm';
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @page{size:${w} auto;margin:2mm;} body{width:${w};font-family:'Courier New',monospace;font-size:12px;text-align:center;color:#000;}
      .hr{border-top:1px dashed #000;margin:6px 0;}
    </style></head><body>
      <h3>${esc(prefs.business_name || 'Bonsai Lavandería')}</h3>
      <div class="hr"></div>
      <div>PRUEBA DE IMPRESIÓN</div>
      <div>Miniprinter ${esc(prefs.printer_width || '80')}mm</div>
      <div>${new Date().toLocaleString('es-MX')}</div>
      <div class="hr"></div>
      <div>Si lees esto, la impresora<br>está bien configurada.</div>
    </body></html>`;
    return sendToPrinter(html);
  }

  // Imprime el ticket del corte de caja en la miniprinter. No es automático: se
  // dispara desde el botón "Imprimir ticket" del corte. Misma vía que printTicket
  // (ESC/POS por Electron, ESC/POS por CUPS en navegador, o HTML como respaldo).
  async function printCorte(sessionId) {
    let c;
    try { c = await api(`/api/cash-sessions/${sessionId}/ticket`); }
    catch (e) { return toast('No se pudo preparar el corte: ' + (e.message || e), 'err'); }

    if (isDesktop() && (prefs.print_mode || 'escpos') === 'escpos') {
      const r = await window.bonsai.printCorte(c, { deviceName: prefs.printer_name || '', width: prefs.printer_width, openDrawer: prefs.open_drawer !== false });
      if (!r || !r.ok) toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err');
      else toast('Ticket de corte impreso', 'ok');
      return;
    }

    if (!isDesktop() && printEnv.server_raw && (prefs.print_mode || 'escpos') === 'escpos') {
      try {
        const r = await postJSON('/api/print/corte', { corte: c, opts: { deviceName: prefs.printer_name || '', width: prefs.printer_width, openDrawer: prefs.open_drawer !== false } });
        if (!r || !r.ok) toast('No se pudo imprimir: ' + ((r && r.reason) || 'revisa la impresora'), 'err');
        else toast('Ticket de corte impreso', 'ok');
      } catch (e) { toast('No se pudo imprimir: ' + (e.message || e), 'err'); }
      return;
    }

    return sendToPrinter(corteTicketHtml(c));
  }

  // Respaldo HTML del ticket de corte (navegador sin CUPS / driver).
  function corteTicketHtml(c) {
    const w = parseInt(prefs.printer_width, 10) === 58 ? 58 : 80;
    const mm = w === 58 ? '54mm' : '76mm';
    const s = c.summary || {}, biz = c.business || {};
    const inc = s.income || { cash: 0, card: 0, transfer: 0, total: 0 };
    const mc = s.movements_cash || s.movements || {};
    const closed = s.status === 'closed';
    const m = (n) => `${biz.currency || '$'}${(Number(n) || 0).toFixed(2)}`;
    const dt = (iso) => iso ? new Date(iso).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
    const row = (l, v, strong) => `<tr><td>${strong ? '<strong>' + esc(l) + '</strong>' : esc(l)}</td><td class="r">${strong ? '<strong>' + v + '</strong>' : v}</td></tr>`;
    const diff = Number(s.difference) || 0;
    const diffLbl = Math.abs(diff) < 0.005 ? 'Cuadra' : diff > 0 ? 'Sobrante' : 'Faltante';
    const body = `
      <h2>${esc(biz.name || 'Lavandería')}</h2>
      ${biz.address ? `<div class="c">${esc(biz.address)}</div>` : ''}
      ${biz.phone ? `<div class="c">Tel: ${esc(biz.phone)}</div>` : ''}
      <div class="hr"></div>
      <div class="big">CORTE #${esc(s.id)}</div>
      <div class="c">${closed ? 'CERRADO' : 'EN CURSO'}</div>
      <div class="hr"></div>
      <div>Vendedor: ${esc(s.vendor || '-')}</div>
      <div>Abrió: ${dt(s.opened_at)}</div>
      ${closed ? `<div>Cerró: ${dt(s.closed_at)}</div>` : ''}
      <div class="hr"></div>
      <div class="big">Cobros por método</div>
      <table>
        ${row('Efectivo', m(inc.cash))}
        ${row('Tarjeta', m(inc.card))}
        ${row('Transferencia', m(inc.transfer))}
        ${row('Total cobrado', m(inc.total), true)}
      </table>
      <div class="hr"></div>
      <div class="big">Resumen de efectivo</div>
      <table>
        ${row('Fondo inicial', m(s.opening_cash))}
        ${row('+ Cobrado efectivo', m(inc.cash))}
        ${row('+ Ingresos', m(mc.deposit || 0))}
        ${row('− Devoluciones', m(mc.refund || 0))}
        ${row('− Retiros', m(mc.withdrawal || 0))}
        ${row('− Gastos', m(mc.expense || 0))}
        ${row('Efectivo esperado', m(s.expected_cash), true)}
        ${closed ? row('Contado', m(s.counted_cash)) : ''}
        ${closed ? row(diffLbl, m(diff), true) : ''}
      </table>
      <div class="hr"></div>
      <table>
        ${row('Pedidos recibidos', String(s.orders_received || 0))}
        ${row('Piezas', String(s.pieces_received || 0))}
        ${row('Saldos generados', m(s.pending_generated || 0))}
      </table>
      <div class="hr"></div>
      <div class="c"><small>${closed ? 'Comprobante de corte' : 'Corte preliminar'} · ${new Date().toLocaleString('es-MX')}</small></div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @page{size:${mm} auto;margin:2mm;} body{width:${mm};font-family:'Courier New',monospace;font-size:11px;color:#000;margin:0;}
      h2{font-size:14px;text-align:center;margin:2px 0;} .c{text-align:center;} .r{text-align:right;}
      table{width:100%;border-collapse:collapse;} td{padding:1px 0;vertical-align:top;} small{font-size:9px;color:#000;}
      .hr{border-top:1px dashed #000;margin:4px 0;} .big{font-size:13px;font-weight:bold;text-align:center;margin:2px 0;}
    </style></head><body>${body}</body></html>`;
  }

  // Descarga el PDF del ticket y lo ABRE en el visor por defecto.
  function openTicketPdf(id) {
    if (window.bonsai && window.bonsai.openTicketPdf) window.bonsai.openTicketPdf(id);
    else window.open('/api/orders/' + id + '/ticket/pdf', '_blank');
  }

  // Descarga el PDF del corte de caja y lo ABRE en el visor por defecto.
  function openCortePdf(id) {
    if (window.bonsai && window.bonsai.openCortePdf) window.bonsai.openCortePdf(id);
    else window.open('/api/cash-sessions/' + id + '/pdf', '_blank');
  }

  async function loadPrefs() {
    try { prefs = await api('/api/preferences'); } catch {}
    return prefs;
  }
  const getPrefs = () => prefs;

  async function loadPrintEnv() {
    try { printEnv = await api('/api/print/env'); } catch {}
    return printEnv;
  }
  const getPrintEnv = () => printEnv;

  return { api, postJSON, $, $$, el, esc, money, fdate, localDate, statusPill, STATUS_LABEL, toast, modal, printTicket, printTicketTest, printCorte, kickDrawer, openTicketPdf, openCortePdf, loadPrefs, getPrefs, loadPrintEnv, getPrintEnv, isDesktop, isMac, PAY_METHODS, payLabel, payMethodField, wirePayMethod, readPayMethod };
})();
