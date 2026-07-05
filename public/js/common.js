'use strict';

// Acciones de orden reutilizables: cobro y entrega (CO2, SE4, SA3).
window.OrderActions = (function () {
  const A = window.App;

  // Modal de cobro con saldo precargado y cálculo de cambio (efectivo).
  function cobrar(order) {
    return new Promise((resolve) => {
      const saldo = order.balance;
      A.modal({
        title: `Cobrar — Folio ${order.folio}`,
        bodyHtml: `
          <div class="row" style="margin-bottom:10px;">
            <div class="field"><label>Total</label><div class="big-total" style="font-size:20px">${A.money(order.total)}</div></div>
            <div class="field"><label>Saldo</label><div class="big-total" style="font-size:20px">${A.money(saldo)}</div></div>
          </div>
          <div class="field" style="margin-bottom:10px;"><label>Método de pago</label>${A.payMethodField('c-method', 'cash')}</div>
          <div class="row">
            <div class="field"><label>Monto a cobrar</label><input id="c-amount" type="number" min="0" step="0.01" value="${saldo.toFixed(2)}" style="width:150px"></div>
          </div>
          <div class="row" style="margin-top:8px;" id="c-cashrow">
            <div class="field"><label>Efectivo recibido</label><input id="c-recv" type="number" min="0" step="0.01" placeholder="0.00" style="width:150px"></div>
            <div class="field"><label>Cambio</label><div class="big-total" id="c-change" style="font-size:20px">$0.00</div></div>
          </div>`,
        onMount(m) {
          const amount = A.$('#c-amount', m), recv = A.$('#c-recv', m), change = A.$('#c-change', m);
          const upd = () => { change.textContent = A.money(Math.max(0, (Number(recv.value) || 0) - (Number(amount.value) || 0))); };
          recv.oninput = upd; amount.oninput = upd; upd();
          // El "efectivo recibido / cambio" solo aplica cuando se cobra en efectivo.
          A.wirePayMethod(m, 'c-method');
          A.$('.seg[data-seg="c-method"]', m).addEventListener('seg-change', (e) => {
            A.$('#c-cashrow', m).style.display = e.detail === 'cash' ? '' : 'none';
          });
        },
        footButtons: [
          { label: 'Cancelar', onClick: (close) => { close(); resolve(null); } },
          { label: 'Cobrar', kind: 'primary', onClick: async (close, m) => {
            const amount = Number(A.$('#c-amount', m).value) || 0;
            if (amount <= 0) return A.toast('Monto inválido', 'err');
            try {
              const updated = await A.postJSON(`/api/orders/${order.id}/payments`, { amount, method: A.readPayMethod(m, 'c-method') });
              A.toast('Pago registrado', 'ok'); close(); resolve(updated);
            } catch (e) { A.toast(e.message, 'err'); }
          } },
        ],
      });
    });
  }

  // Entrega: exige saldo 0 (si hay, cobra primero). Marca delivered.
  async function entregar(order, { print = false } = {}) {
    let current = order;
    if (current.balance > 0.001) {
      const paid = await cobrar(current);
      if (!paid) return null;
      current = paid;
    }
    try {
      const delivered = await A.postJSON(`/api/orders/${current.id}/status`, { status: 'delivered' });
      A.toast(`Folio ${delivered.folio} entregado`, 'ok');
      if (print) await A.printTicket(delivered.id, 'delivery');
      return delivered;
    } catch (e) { A.toast(e.message, 'err'); return null; }
  }

  // Avanzar estado (kanban / detalle).
  async function setStatus(order, status) {
    try { return await A.postJSON(`/api/orders/${order.id}/status`, { status }); }
    catch (e) { A.toast(e.message, 'err'); return null; }
  }

  // Cancelar pedido. Si tiene dinero abonado, ofrece devolverlo (sale de la
  // caja abierta actual). Lo cobrado no se borra, queda en la auditoría.
  function cancelar(order) {
    return new Promise((resolve) => {
      const paid = order.advance || 0;
      A.modal({
        title: `Cancelar pedido — Folio ${order.folio}`,
        bodyHtml: `
          <div class="muted" style="margin-bottom:10px;">Esta acción marca el pedido como cancelado y no se podrá editar.</div>
          ${paid > 0 ? `<div class="card" style="background:var(--warn-bg);border-color:var(--warn);margin:0 0 12px;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input type="checkbox" id="cx-refund" checked> Devolver lo pagado (<strong>${A.money(paid)}</strong>)
            </label>
            <div class="field" style="margin-top:10px;"><label>Método de devolución</label>${A.payMethodField('cx-method', 'cash')}</div>
            <div class="muted" style="font-size:12px;margin-top:8px;">Si es en efectivo, sale de la caja abierta. Tarjeta/transferencia se registran sin tocar el efectivo del cajón.</div>
          </div>` : ''}
          <div class="field"><label>Motivo (opcional)</label><input class="input" id="cx-reason" placeholder="ej. el cliente desistió"></div>`,
        onMount(m) { if (paid > 0) A.wirePayMethod(m, 'cx-method'); },
        footButtons: [
          { label: 'No cancelar', onClick: (c) => { c(); resolve(null); } },
          { label: 'Cancelar pedido', kind: 'danger', icon: 'ti-ban', onClick: async (close, m) => {
            const body = { reason: A.$('#cx-reason', m).value.trim() };
            if (paid > 0) { body.refund = A.$('#cx-refund', m).checked; body.refund_method = A.readPayMethod(m, 'cx-method'); }
            try {
              const r = await A.postJSON(`/api/orders/${order.id}/cancel`, body);
              A.toast(`Folio ${order.folio} cancelado${r.refunded ? ' · devuelto ' + A.money(r.refunded) : ''}`, 'ok');
              close(); resolve(r);
            } catch (e) { A.toast(e.message, 'err'); }
          } },
        ],
      });
    });
  }

  return { cobrar, entregar, setStatus, cancelar };
})();
