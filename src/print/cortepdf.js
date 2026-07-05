'use strict';

const PDFDocument = require('pdfkit');

// Genera el comprobante de corte de caja en PDF tamaño carta (CO5).
function money(sym, n) { return `${sym || '$'}${(Number(n) || 0).toFixed(2)}`; }
function fdt(iso) { return iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—'; }

const MOVE_LABEL = { refund: 'Devolución', withdrawal: 'Retiro', deposit: 'Ingreso', expense: 'Gasto' };

async function buildCortePdf(p) {
  const s = p.summary;
  const sym = p.business && p.business.currency;
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 48, bottom: 48, left: 48, right: 48 } });
  const chunks = [];
  doc.on('data', (d) => chunks.push(d));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width - 96; // ancho útil
  const left = 48;

  // Encabezado
  doc.font('Helvetica-Bold').fontSize(16).text(p.business ? p.business.name : 'Lavandería', { align: 'center' });
  doc.font('Helvetica').fontSize(10);
  if (p.business && p.business.address) doc.text(p.business.address, { align: 'center' });
  if (p.business && p.business.phone) doc.text('Tel: ' + p.business.phone, { align: 'center' });
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(14).text(`CORTE DE CAJA #${s.id}`, { align: 'center' });
  doc.font('Helvetica').fontSize(10)
    .text(`${s.status === 'closed' ? 'Cerrado' : 'Abierto'}  ·  Vendedor: ${s.vendor}`, { align: 'center' });
  doc.moveDown(0.5);

  const rule = () => { doc.moveTo(left, doc.y).lineTo(left + W, doc.y).strokeColor('#cccccc').lineWidth(1).stroke(); doc.moveDown(0.4); };
  const section = (title) => { doc.moveDown(0.4); doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text(title); doc.moveDown(0.2); rule(); };
  const row = (l, r, opts = {}) => {
    const y = doc.y;
    doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 10).fillColor(opts.color || '#111');
    doc.text(l, left, y, { width: W * 0.62, continued: false });
    doc.text(r, left + W * 0.62, y, { width: W * 0.38, align: 'right' });
    doc.moveDown(0.15);
  };

  rule();
  row('Apertura', fdt(s.opened_at));
  row('Cierre', s.closed_at ? fdt(s.closed_at) : '— (en curso)');

  // Resumen operativo
  section('Actividad del turno');
  row('Pedidos recibidos', String(s.orders_received || 0));
  row('Piezas recibidas', String(s.pieces_received || 0));
  row('Saldos generados (por cobrar)', money(sym, s.pending_generated));

  // Cobros del turno por método
  section('Cobros del turno');
  row('Efectivo', money(sym, s.income.cash));
  row('Tarjeta', money(sym, s.income.card));
  row('Transferencia', money(sym, s.income.transfer));
  row('Total cobrado', money(sym, s.income.total), { bold: true });

  // Movimientos
  const mv = s.movements || {};
  if ((mv.refund || 0) + (mv.withdrawal || 0) + (mv.deposit || 0) + (mv.expense || 0) > 0) {
    section('Movimientos del turno');
    row('Devoluciones', '- ' + money(sym, mv.refund), { color: '#b00' });
    row('Retiros', '- ' + money(sym, mv.withdrawal), { color: '#b00' });
    row('Gastos', '- ' + money(sym, mv.expense), { color: '#b00' });
    row('Ingresos extra', '+ ' + money(sym, mv.deposit), { color: '#070' });
    if (Array.isArray(p.movements) && p.movements.length) {
      doc.moveDown(0.2);
      for (const m of p.movements) {
        doc.font('Helvetica').fontSize(8.5).fillColor('#555')
          .text(`  · ${MOVE_LABEL[m.type] || m.type} ${money(sym, m.amount)}`
            + (m.order_folio ? ` — folio ${m.order_folio}` : '') + (m.note ? ` — ${m.note}` : ''));
      }
      doc.fillColor('#111');
    }
  }

  // Cuadre de efectivo (solo el efectivo está físicamente en el cajón)
  section('Cuadre de efectivo');
  row('Fondo inicial (dinero al abrir)', money(sym, s.opening_cash));
  row('Dinero del corte (esperado)', money(sym, s.expected_cash), { bold: true });
  if (s.status === 'closed') {
    row('Dinero actual contado', money(sym, s.counted_cash), { bold: true });
    const diff = Number(s.difference) || 0;
    const lbl = diff === 0 ? 'Cuadra exacto' : diff > 0 ? 'Sobrante' : 'Faltante';
    row(`Diferencia (${lbl})`, money(sym, diff), { bold: true, size: 12, color: diff < 0 ? '#b00' : diff > 0 ? '#a60' : '#070' });
  }

  if (s.notes) { section('Observaciones de apertura'); doc.font('Helvetica').fontSize(9).text(s.notes); }
  if (s.closing_notes) { section('Observaciones de cierre'); doc.font('Helvetica').fontSize(9).text(s.closing_notes); }

  doc.moveDown(1.2);
  doc.font('Helvetica').fontSize(9).fillColor('#777')
    .text(`Generado ${new Date().toLocaleString('es-MX')}`, { align: 'center' });

  doc.end();
  return done;
}

module.exports = { buildCortePdf };
