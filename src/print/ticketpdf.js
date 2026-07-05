'use strict';

const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

// Genera el ticket en PDF tamaño rollo (58/80mm) con PDFKit (AP10).
// A diferencia del ESC/POS, el PDF sí conserva acentos (fuente Helvetica/Courier).

function money(sym, n) { return `${sym || '$'}${(Number(n) || 0).toFixed(2)}`; }
function fdate(iso) { return iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-'; }

async function buildTicketPdf(t) {
  const widthMm = parseInt(t.business && t.business.printer_width, 10) === 58 ? 58 : 80;
  const W = (widthMm / 25.4) * 72;          // ancho del papel en puntos
  const margin = 8;
  const innerW = W - margin * 2;
  const FS = 8;                              // tamaño base (monoespaciado)
  const chars = Math.floor(innerW / (FS * 0.6));

  // Altura estimada del contenido (para el tamaño de página).
  const H = 60 + 24 + 110 + 16 + 78 + t.items.length * 26 + 84
    + (t.notes ? 46 : 0) + (t.business && t.business.legend ? 46 : 0) + 30;

  const doc = new PDFDocument({ size: [W, H], margins: { top: margin, bottom: margin, left: margin, right: margin } });
  const chunks = [];
  doc.on('data', (d) => chunks.push(d));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const sym = t.business && t.business.currency;
  const hr = () => { doc.font('Courier').fontSize(FS).text('-'.repeat(chars), { align: 'center' }); };
  const lr = (l, r) => {
    l = String(l); r = String(r);
    const space = Math.max(1, chars - l.length - r.length);
    doc.font('Courier').fontSize(FS).text(l + ' '.repeat(space) + r);
  };

  // Encabezado
  doc.font('Helvetica-Bold').fontSize(13).text(t.business ? t.business.name : 'Lavandería', { align: 'center' });
  doc.font('Helvetica').fontSize(8);
  if (t.business && t.business.address) doc.text(t.business.address, { align: 'center' });
  if (t.business && t.business.phone) doc.text('Tel: ' + t.business.phone, { align: 'center' });
  doc.moveDown(0.3); hr();

  doc.font('Helvetica-Bold').fontSize(12).text('FOLIO ' + t.folio, { align: 'center' });

  // QR centrado
  try {
    const qrBuf = await QRCode.toBuffer(t.qr_token, { margin: 1, width: 220 });
    const qs = Math.min(110, innerW);
    doc.image(qrBuf, (W - qs) / 2, doc.y + 2, { width: qs });
    doc.y += qs + 4;
    doc.font('Helvetica').fontSize(7).text('Escanee este QR para recoger', { align: 'center' });
  } catch {}
  hr();

  // Datos
  doc.font('Helvetica').fontSize(8);
  doc.text('Cliente: ' + (t.customer ? t.customer.name : 'Mostrador'));
  doc.text('Entrada: ' + fdate(t.received_at));
  doc.text('Entrega: ' + fdate(t.promised_at));
  doc.text('Piezas: ' + t.pieces_count + (t.total_weight ? '   Peso: ' + t.total_weight + ' kg' : ''));
  hr();

  // Líneas
  for (const it of (t.items || [])) {
    doc.font('Helvetica').fontSize(8).text(it.description || 'Servicio');
    const q = it.pricing_mode === 'por_kilo' ? `${it.weight} kg x ${money(sym, it.unit_price)}` : `${it.qty} x ${money(sym, it.unit_price)}`;
    lr('  ' + q, money(sym, it.subtotal));
  }
  hr();
  doc.font('Courier-Bold').fontSize(FS); lr('TOTAL', money(sym, t.total));
  doc.font('Courier').fontSize(FS); lr('Pagado', money(sym, t.advance));
  doc.font('Courier-Bold').fontSize(FS); lr('SALDO', money(sym, t.balance));
  hr();

  if (t.notes) {
    doc.font('Helvetica-Bold').fontSize(8).text('Observaciones:');
    doc.font('Helvetica').fontSize(8).text(t.notes);
    doc.moveDown(0.2); hr();
  }
  if (t.business && t.business.legend) {
    doc.font('Helvetica').fontSize(7).text(t.business.legend, { align: 'center' });
  }

  doc.end();
  return done;
}

module.exports = { buildTicketPdf };
