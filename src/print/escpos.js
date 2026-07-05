'use strict';

// Generador de tickets en ESC/POS para miniprinters térmicas (TK1/TK2/TK5).
// El QR lo dibuja la propia impresora (comando nativo GS ( k), así no
// dependemos del driver gráfico de cada marca.

// Quita acentos y ñ -> n para evitar caracteres corruptos en codepages POS.
const deburr = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');

const ESC = 0x1b, GS = 0x1d;

// Pulso para abrir el cajón de dinero conectado al puerto RJ11 de la miniprinter.
// ESC p m t1 t2: m=0 (pin 2, lo usual), t1/t2 = duración ON/OFF del pulso.
const DRAWER_KICK = [ESC, 0x70, 0x00, 0x19, 0xfa];

class Builder {
  constructor(width) {
    this.width = width === 58 ? 32 : 48;   // caracteres por línea (Font A)
    this.qrModule = width === 58 ? 6 : 8;
    this.buf = [];
  }
  raw(arr) { this.buf.push(Buffer.from(arr)); return this; }
  text(s) { this.buf.push(Buffer.from(deburr(s), 'ascii')); return this; }
  line(s = '') { return this.text(s + '\n'); }
  init() { return this.raw([ESC, 0x40]); }
  kick() { return this.raw(DRAWER_KICK); }   // abre el cajón de dinero
  alignL() { return this.raw([ESC, 0x61, 0]); }
  alignC() { return this.raw([ESC, 0x61, 1]); }
  bold(on) { return this.raw([ESC, 0x45, on ? 1 : 0]); }
  size(n) { return this.raw([GS, 0x21, n]); }     // GS ! n (alto/ancho)
  hr() { return this.line('-'.repeat(this.width)); }
  lr(left, right) {
    left = deburr(left); right = deburr(right);
    let space = this.width - left.length - right.length;
    if (space < 1) { left = left.slice(0, Math.max(0, this.width - right.length - 1)); space = Math.max(1, this.width - left.length - right.length); }
    return this.line(left + ' '.repeat(space) + right);
  }
  qr(data) {
    const d = Buffer.from(String(data), 'ascii');
    const store = d.length + 3;
    this.raw([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);          // modelo 2
    this.raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, this.qrModule]);       // tamaño módulo
    this.raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30]);                // corrección L
    this.raw([GS, 0x28, 0x6b, store & 0xff, (store >> 8) & 0xff, 0x31, 0x50, 0x30]);
    this.buf.push(d);                                                        // datos
    this.raw([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]);                // imprimir
    return this;
  }
  cut() { return this.text('\n\n\n\n').raw([GS, 0x56, 0x00]); } // alimentar y corte total
  done() { return Buffer.concat(this.buf); }
}

function money(sym, n) { return `${sym || '$'}${(Number(n) || 0).toFixed(2)}`; }
function fdate(iso) { return iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-'; }
function fdatetime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' })
    + ' ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

// Construye el ticket de una orden. mode: 'ticket' | 'delivery' | 'interno'.
// 'interno' = copia "CONTROL INTERNO" que se queda con la ropa para identificarla:
// sin importes, con folio grande, QR, cliente, piezas y observaciones.
function buildTicket(t, { width = 80, mode = 'ticket', openDrawer = false } = {}) {
  const b = new Builder(Number(width) || 80);
  const sym = t.business && t.business.currency;
  const interno = mode === 'interno';
  b.init();
  if (openDrawer) b.kick();
  b.alignC();
  b.size(0x11).bold(true).line(t.business ? t.business.name : 'Lavanderia').bold(false).size(0x00);
  if (t.business && t.business.address) b.line(t.business.address);
  if (t.business && t.business.phone) b.line('Tel: ' + t.business.phone);
  b.hr();
  const banner = mode === 'delivery' ? 'ENTREGA' : interno ? 'CONTROL INTERNO' : 'FOLIO ' + t.folio;
  b.size(0x11).bold(true).line(banner).bold(false).size(0x00);
  if (interno) b.size(0x11).bold(true).line('FOLIO ' + t.folio).bold(false).size(0x00);
  if (t.qr_token) { b.qr(t.qr_token); b.line(interno ? 'Escanee para localizar' : 'Escanee para recoger'); }
  b.hr();
  b.alignL();
  b.line('Cliente: ' + (t.customer ? t.customer.name : 'Mostrador'));
  if (interno && t.customer && t.customer.phone) b.line('Tel: ' + t.customer.phone);
  b.line('Entrada: ' + fdate(t.received_at));
  b.line('Entrega: ' + fdate(t.promised_at));
  b.line('Piezas: ' + t.pieces_count + (t.total_weight ? '   Peso: ' + t.total_weight + ' kg' : ''));
  b.hr();
  for (const it of (t.items || [])) {
    if (interno) {
      const q = it.pricing_mode === 'por_kilo' ? `${it.weight} kg` : `${it.qty} x`;
      b.line(q + ' ' + deburr(it.description || 'Servicio'));
    } else {
      b.line(deburr(it.description || 'Servicio'));
      const q = it.pricing_mode === 'por_kilo' ? `${it.weight} kg x ${money(sym, it.unit_price)}` : `${it.qty} x ${money(sym, it.unit_price)}`;
      b.lr('  ' + q, money(sym, it.subtotal));
    }
  }
  b.hr();
  if (!interno) {
    b.bold(true).lr('TOTAL', money(sym, t.total)).bold(false);
    b.lr('Pagado', money(sym, t.advance));
    b.bold(true).lr('SALDO', money(sym, t.balance)).bold(false);
    b.hr();
  }
  if (t.notes) { b.alignL().bold(true).line('Observaciones:').bold(false); wrap(t.notes, b.width).forEach(l => b.line(l)); b.alignC().hr(); }
  if (interno) { b.alignC().line('*** USO INTERNO - NO ENTREGAR ***'); }
  else if (t.business && t.business.legend) { b.alignC(); wrap(t.business.legend, b.width).forEach(l => b.line(l)); }
  b.cut();
  return b.done();
}

// Ticket de prueba para configurar la impresora.
function buildTest({ width = 80, business = 'Bonsai Lavanderia' } = {}) {
  const b = new Builder(Number(width) || 80);
  b.init().alignC();
  b.size(0x11).bold(true).line(business).bold(false).size(0x00);
  b.hr().line('PRUEBA DE IMPRESION').line('Miniprinter ' + width + 'mm');
  b.qr('BONSAI-PRUEBA');
  b.line(new Date().toLocaleString('es-MX')).hr();
  b.line('Si lees esto y el QR,').line('la impresora esta lista.');
  b.cut();
  return b.done();
}

// Ticket del corte de caja. payload = { business, summary, movements } (la misma
// forma que arma el PDF). Si el corte está abierto sale como "preliminar"; cerrado,
// como comprobante con contado y diferencia.
function buildCorte(payload, { width = 80, openDrawer = false } = {}) {
  const b = new Builder(Number(width) || 80);
  const biz = payload.business || {};
  const s = payload.summary || {};
  const inc = s.income || { cash: 0, card: 0, transfer: 0, total: 0 };
  const mc = s.movements_cash || s.movements || {};
  const sym = biz.currency;
  const closed = s.status === 'closed';

  b.init();
  if (openDrawer) b.kick();
  b.alignC();
  b.size(0x11).bold(true).line(biz.name || 'Lavanderia').bold(false).size(0x00);
  if (biz.address) b.line(biz.address);
  if (biz.phone) b.line('Tel: ' + biz.phone);
  b.hr();
  b.size(0x11).bold(true).line('CORTE #' + s.id).bold(false).size(0x00);
  b.line(closed ? 'CERRADO' : 'EN CURSO');
  b.hr();
  b.alignL();
  b.line('Vendedor: ' + (s.vendor || '-'));
  b.line('Abrio: ' + fdatetime(s.opened_at));
  if (closed) b.line('Cerro: ' + fdatetime(s.closed_at));
  b.hr();

  b.bold(true).line('COBROS POR METODO').bold(false);
  b.lr('Efectivo', money(sym, inc.cash));
  b.lr('Tarjeta', money(sym, inc.card));
  b.lr('Transferencia', money(sym, inc.transfer));
  b.bold(true).lr('Total cobrado', money(sym, inc.total)).bold(false);
  b.hr();

  b.bold(true).line('RESUMEN DE EFECTIVO').bold(false);
  b.lr('Fondo inicial', money(sym, s.opening_cash));
  b.lr('+ Cobrado efvo', money(sym, inc.cash));
  b.lr('+ Ingresos', money(sym, mc.deposit || 0));
  b.lr('- Devoluciones', money(sym, mc.refund || 0));
  b.lr('- Retiros', money(sym, mc.withdrawal || 0));
  b.lr('- Gastos', money(sym, mc.expense || 0));
  b.bold(true).lr('Efvo esperado', money(sym, s.expected_cash)).bold(false);
  if (closed) {
    b.lr('Contado', money(sym, s.counted_cash));
    const diff = Number(s.difference) || 0;
    const lbl = Math.abs(diff) < 0.005 ? 'Cuadra' : diff > 0 ? 'Sobrante' : 'Faltante';
    b.bold(true).lr(lbl, money(sym, diff)).bold(false);
  }
  b.hr();

  b.lr('Pedidos recibidos', String(s.orders_received || 0));
  b.lr('Piezas', String(s.pieces_received || 0));
  b.lr('Saldos generados', money(sym, s.pending_generated || 0));
  b.hr();
  b.alignC().line(closed ? 'Comprobante de corte' : 'Corte preliminar');
  b.line(new Date().toLocaleString('es-MX'));
  b.cut();
  return b.done();
}

function wrap(s, width) {
  s = deburr(s); const words = s.split(/\s+/); const out = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width) { if (cur) out.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}

// Solo abre el cajón, sin imprimir nada. Para ingresos/egresos en efectivo,
// donde se mueve dinero del cajón pero no hay ticket.
function buildDrawer() {
  return Buffer.concat([Buffer.from([ESC, 0x40]), Buffer.from(DRAWER_KICK)]);
}

module.exports = { buildTicket, buildTest, buildCorte, buildDrawer };
