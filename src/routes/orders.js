'use strict';

const express = require('express');
const QRCode = require('qrcode');
const { buildTicketPdf } = require('../print/ticketpdf');
const { nextFolio, newQrToken } = require('../db/folio');
const { computeSubtotal, recalcOrder, logEvent, isValidTransition } = require('../db/orders');
const { getOpenSessionId } = require('../db/cashsessions');
const { readPreferences } = require('../storage/preferences');

// Órdenes: entrada, líneas, estados, pagos, salida por QR y ticket
// (AP4, AP5, AP6, AP7, AP10, AP12).
module.exports = function ordersRouter(db) {
  const router = express.Router();
  const now = () => new Date().toISOString();

  function fullOrder(id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!order) return null;
    order.customer = order.customer_id
      ? db.prepare('SELECT id, name, phone, notes FROM customers WHERE id = ?').get(order.customer_id)
      : null;
    order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(id);
    order.payments = db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id').all(id);
    order.events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY id').all(id);
    return order;
  }

  function insertItem(orderId, raw) {
    const item = {
      order_id: orderId,
      service_id: raw.service_id ?? null,
      description: raw.description ?? null,
      pricing_mode: raw.pricing_mode || 'por_kilo',
      qty: Number(raw.qty) || 0,
      weight: Number(raw.weight) || 0,
      unit_price: Number(raw.unit_price) || 0,
      notes: raw.notes ?? null,
    };
    item.subtotal = computeSubtotal(item);
    const info = db.prepare(
      `INSERT INTO order_items (order_id, service_id, description, pricing_mode, qty, weight, unit_price, subtotal, notes)
       VALUES (@order_id, @service_id, @description, @pricing_mode, @qty, @weight, @unit_price, @subtotal, @notes)`
    ).run(item);
    return info.lastInsertRowid;
  }

  // ---- GET /api/orders  (lista con filtros) ----
  router.get('/', (req, res) => {
    const { status, customer_id, date_from, date_to, search, overdue } = req.query;
    const clauses = ['o.archived = 0'];
    const params = {};
    if (status) { clauses.push('o.status = @status'); params.status = status; }
    if (customer_id) { clauses.push('o.customer_id = @customer_id'); params.customer_id = customer_id; }
    if (date_from) { clauses.push('o.received_at >= @date_from'); params.date_from = date_from; }
    if (date_to) { clauses.push('o.received_at <= @date_to'); params.date_to = date_to; }
    if (overdue === '1') { clauses.push("o.status != 'delivered' AND o.promised_at IS NOT NULL AND o.promised_at < @today"); params.today = now(); }
    if (search) {
      clauses.push('(o.folio LIKE @q OR c.name LIKE @q OR c.phone LIKE @q)');
      params.q = `%${search}%`;
    }
    const where = `WHERE ${clauses.join(' AND ')}`;
    const rows = db.prepare(
      `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       ${where} ORDER BY o.received_at DESC LIMIT 500`
    ).all(params);
    res.json(rows);
  });

  // ---- GET /api/orders/by-qr/:token  (salida por escaneo, AP12) ----
  router.get('/by-qr/:token', (req, res) => {
    const order = db.prepare('SELECT id FROM orders WHERE qr_token = ?').get(req.params.token);
    if (!order) return res.status(404).json({ error: 'QR no reconocido' });
    res.json(fullOrder(order.id));
  });

  // ---- GET /api/orders/:id ----
  router.get('/:id', (req, res) => {
    const order = fullOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    res.json(order);
  });

  // ---- POST /api/orders  (crea orden completa en una transacción, AP4) ----
  // body: { customer_id, promised_at, notes, items:[...], payment:{amount,method} }
  router.post('/', (req, res) => {
    const b = req.body || {};
    if (!Array.isArray(b.items) || b.items.length === 0) {
      return res.status(400).json({ error: 'La orden necesita al menos una prenda/servicio' });
    }
    // Estricto total: no se recibe ropa sin una caja abierta (todo pedido nace en un corte).
    if (!getOpenSessionId(db)) {
      return res.status(409).json({ error: 'Abre una caja antes de recibir pedidos', code: 'NO_OPEN_SESSION' });
    }
    const prefs = readPreferences();
    const ts = now();
    try {
      const result = db.transaction(() => {
        // Corte donde nace el pedido y al que se liga el dinero cobrado ahora.
        const sessionId = getOpenSessionId(db);
        const folio = nextFolio(db, prefs.folio_prefix || '');
        const qr_token = newQrToken();
        const info = db.prepare(
          `INSERT INTO orders (folio, qr_token, customer_id, received_at, promised_at, status,
                               total, advance, balance, pieces_count, total_weight, notes, cash_session_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'received', 0, 0, 0, 0, 0, ?, ?, ?, ?)`
        ).run(folio, qr_token, b.customer_id ?? null, ts, b.promised_at ?? null, b.notes ?? null, sessionId, ts, ts);
        const orderId = info.lastInsertRowid;

        for (const it of b.items) insertItem(orderId, it);

        // Abono / liquidación al recibir (opcional).
        if (b.payment && Number(b.payment.amount) > 0) {
          db.prepare(
            `INSERT INTO payments (order_id, amount, method, paid_at, notes, cash_session_id) VALUES (?, ?, ?, ?, ?, ?)`
          ).run(orderId, Number(b.payment.amount), b.payment.method || prefs.default_payment_method || 'cash', ts, b.payment.notes ?? null, sessionId);
          logEvent(db, orderId, 'payment', { note: `Abono inicial ${b.payment.amount}` });
        }

        recalcOrder(db, orderId);
        logEvent(db, orderId, 'created', { to_status: 'received', note: `Folio ${folio}` });
        return orderId;
      })();
      res.status(201).json(fullOrder(result));
    } catch (e) {
      res.status(500).json({ error: 'No se pudo crear la orden', detail: String(e.message || e) });
    }
  });

  // ---- PATCH /api/orders/:id  (cabecera) ----
  router.patch('/:id', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    const b = req.body || {};
    db.prepare(
      `UPDATE orders SET customer_id = ?, promised_at = ?, notes = ?, updated_at = ? WHERE id = ?`
    ).run(b.customer_id ?? o.customer_id, b.promised_at ?? o.promised_at, b.notes ?? o.notes, now(), o.id);
    logEvent(db, o.id, 'edited');
    res.json(fullOrder(o.id));
  });

  // ---- Líneas de la orden (AP5) ----
  function assertEditable(o, res) {
    if (o.status === 'delivered') { res.status(409).json({ error: 'La orden ya fue entregada; no se puede editar' }); return false; }
    if (o.status === 'cancelled' || o.cancelled_at) { res.status(409).json({ error: 'El pedido está cancelado; no se puede editar' }); return false; }
    return true;
  }

  router.post('/:id/items', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    if (!assertEditable(o, res)) return;
    db.transaction(() => { insertItem(o.id, req.body || {}); recalcOrder(db, o.id); logEvent(db, o.id, 'edited', { note: 'Línea agregada' }); })();
    res.status(201).json(fullOrder(o.id));
  });

  router.patch('/:id/items/:itemId', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    if (!assertEditable(o, res)) return;
    const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(req.params.itemId, o.id);
    if (!item) return res.status(404).json({ error: 'Línea no encontrada' });
    const merged = { ...item, ...req.body };
    merged.subtotal = computeSubtotal(merged);
    db.transaction(() => {
      db.prepare(
        `UPDATE order_items SET service_id=?, description=?, pricing_mode=?, qty=?, weight=?, unit_price=?, subtotal=?, notes=? WHERE id=?`
      ).run(merged.service_id ?? null, merged.description ?? null, merged.pricing_mode, Number(merged.qty)||0,
            Number(merged.weight)||0, Number(merged.unit_price)||0, merged.subtotal, merged.notes ?? null, item.id);
      recalcOrder(db, o.id); logEvent(db, o.id, 'edited', { note: 'Línea editada' });
    })();
    res.json(fullOrder(o.id));
  });

  router.delete('/:id/items/:itemId', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    if (!assertEditable(o, res)) return;
    db.transaction(() => {
      db.prepare('DELETE FROM order_items WHERE id = ? AND order_id = ?').run(req.params.itemId, o.id);
      recalcOrder(db, o.id); logEvent(db, o.id, 'edited', { note: 'Línea eliminada' });
    })();
    res.json(fullOrder(o.id));
  });

  // ---- POST /api/orders/:id/status  (cambio de estado, AP6) ----
  router.post('/:id/status', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    const to = (req.body || {}).status;
    const force = (req.body || {}).force === true;
    if (!isValidTransition(o.status, to)) {
      return res.status(409).json({ error: `Transición inválida de ${o.status} a ${to}` });
    }
    if (to === 'delivered' && o.balance > 0 && !force) {
      return res.status(409).json({ error: 'La orden tiene saldo pendiente', balance: o.balance, code: 'BALANCE_DUE' });
    }
    const ts = now();
    const delivered_at = to === 'delivered' ? ts : o.delivered_at;
    db.transaction(() => {
      db.prepare('UPDATE orders SET status = ?, delivered_at = ?, updated_at = ? WHERE id = ?').run(to, delivered_at, ts, o.id);
      logEvent(db, o.id, to === 'delivered' ? 'delivered' : 'status_changed', { from_status: o.status, to_status: to });
    })();
    res.json(fullOrder(o.id));
  });

  // ---- Pagos (AP7) ----
  router.post('/:id/payments', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    const amount = Number((req.body || {}).amount);
    if (!(amount > 0)) return res.status(400).json({ error: 'El monto debe ser mayor a cero' });
    if (amount > o.balance + 0.001) {
      return res.status(409).json({ error: 'El pago excede el saldo', balance: o.balance, code: 'OVERPAY' });
    }
    // Todo cobro debe pertenecer a un corte; sin caja abierta no se registra dinero.
    const sessionId = getOpenSessionId(db);
    if (!sessionId) {
      return res.status(409).json({ error: 'Abre una caja para registrar el cobro', code: 'NO_OPEN_SESSION' });
    }
    const method = (req.body || {}).method || readPreferences().default_payment_method || 'cash';
    db.transaction(() => {
      // El pago se liga al corte abierto en este instante.
      db.prepare('INSERT INTO payments (order_id, amount, method, paid_at, notes, cash_session_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(o.id, amount, method, now(), (req.body || {}).notes ?? null, sessionId);
      recalcOrder(db, o.id);
      logEvent(db, o.id, 'payment', { note: `Pago ${amount} (${method})` });
    })();
    res.status(201).json(fullOrder(o.id));
  });

  // ---- POST /api/orders/:id/cancel  (cancelar pedido, con devolución opcional) ----
  // body: { reason, refund (bool), refund_method }
  // Lo cobrado NO se borra (auditoría); la devolución es una salida de efectivo
  // en el corte ABIERTO actual — un corte cerrado es inmutable.
  router.post('/:id/cancel', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    if (o.cancelled_at) return res.status(409).json({ error: 'El pedido ya está cancelado' });
    if (o.status === 'delivered') return res.status(409).json({ error: 'No se puede cancelar un pedido ya entregado' });

    const b = req.body || {};
    const refund = b.refund === true && o.advance > 0;
    const sessionId = getOpenSessionId(db);
    if (refund && !sessionId) {
      return res.status(409).json({ error: 'Abre una caja para registrar la devolución del dinero', code: 'NO_OPEN_SESSION' });
    }
    const ts = now();
    try {
      db.transaction(() => {
        db.prepare(`UPDATE orders SET status='cancelled', cancelled_at=?, updated_at=? WHERE id=?`).run(ts, ts, o.id);
        if (refund) {
          db.prepare(
            `INSERT INTO cash_movements (cash_session_id, type, amount, method, order_id, note, created_at)
             VALUES (?, 'refund', ?, ?, ?, ?, ?)`
          ).run(sessionId, +o.advance.toFixed(2), b.refund_method || 'cash', o.id, `Devolución por cancelación del folio ${o.folio}`, ts);
        }
        logEvent(db, o.id, 'cancelled', { from_status: o.status, to_status: 'cancelled',
          note: b.reason ? `Cancelado: ${b.reason}` : 'Cancelado' + (refund ? ` (devolución ${o.advance})` : '') });
      })();
      res.json({ ...fullOrder(o.id), refunded: refund ? +o.advance.toFixed(2) : 0 });
    } catch (e) {
      res.status(500).json({ error: 'No se pudo cancelar el pedido', detail: String(e.message || e) });
    }
  });

  router.delete('/:id/payments/:payId', (req, res) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) return res.status(404).json({ error: 'Orden no encontrada' });
    db.transaction(() => {
      db.prepare('DELETE FROM payments WHERE id = ? AND order_id = ?').run(req.params.payId, o.id);
      recalcOrder(db, o.id);
      logEvent(db, o.id, 'edited', { note: 'Pago corregido (eliminado)' });
    })();
    res.json(fullOrder(o.id));
  });

  // ---- GET /api/orders/:id/ticket  (payload + QR, AP10 / TK5) ----
  router.get('/:id/ticket', async (req, res) => {
    const order = fullOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    const prefs = readPreferences();
    let qr_data_url = null;
    try { qr_data_url = await QRCode.toDataURL(order.qr_token, { margin: 1, width: 220 }); } catch {}
    logEvent(db, order.id, 'printed');
    res.json({
      business: {
        name: prefs.business_name, address: prefs.address, phone: prefs.phone,
        currency: prefs.currency_symbol, legend: prefs.ticket_legend, printer_width: prefs.printer_width,
      },
      folio: order.folio,
      qr_token: order.qr_token,
      qr_data_url,
      customer: order.customer,
      received_at: order.received_at,
      promised_at: order.promised_at,
      notes: order.notes,
      items: order.items,
      pieces_count: order.pieces_count,
      total_weight: order.total_weight,
      total: order.total,
      advance: order.advance,
      balance: order.balance,
    });
  });

  // ---- GET /api/orders/:id/ticket/pdf  (PDF descargable, AP10) ----
  router.get('/:id/ticket/pdf', async (req, res) => {
    const order = fullOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Orden no encontrada' });
    const prefs = readPreferences();
    const payload = {
      business: { name: prefs.business_name, address: prefs.address, phone: prefs.phone, currency: prefs.currency_symbol, legend: prefs.ticket_legend, printer_width: prefs.printer_width },
      folio: order.folio, qr_token: order.qr_token, customer: order.customer,
      received_at: order.received_at, promised_at: order.promised_at, notes: order.notes,
      items: order.items, pieces_count: order.pieces_count, total_weight: order.total_weight,
      total: order.total, advance: order.advance, balance: order.balance,
    };
    try {
      const pdf = await buildTicketPdf(payload);
      logEvent(db, order.id, 'printed');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ticket-${order.folio}.pdf"`);
      res.end(pdf);
    } catch (e) { res.status(500).json({ error: 'No se pudo generar el PDF', detail: String(e.message || e) }); }
  });

  return router;
};
