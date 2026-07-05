'use strict';

// 002_cash_sessions — Corte de caja como sesión (abrir/cerrar) + historial.
//   * cash_sessions: un turno de caja, con fondo inicial y cierre contado.
//   * cash_movements: devoluciones, retiros, ingresos y gastos del turno.
//   * payments.cash_session_id: el dinero se liga al corte ABIERTO al cobrar.
//   * orders.cash_session_id: corte donde NACIÓ el pedido (solo operativo).
//   * orders.cancelled_at: cancelación de pedido (con devolución opcional).
// Regla contable: un corte cerrado es inmutable; por eso al cerrar se
// congela un snapshot de totales en la propia fila.
// Forward-only: una vez publicada, nunca se edita.
module.exports = {
  version: 2,
  name: 'cash_sessions',
  up(db) {
    db.exec(`
      -- cash_sessions: turnos de caja (CO5)
      CREATE TABLE IF NOT EXISTS cash_sessions (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        vendor               TEXT NOT NULL,
        status               TEXT NOT NULL DEFAULT 'open',  -- 'open' | 'closed'
        opened_at            TEXT NOT NULL,
        closed_at            TEXT,
        opening_cash         REAL NOT NULL DEFAULT 0,
        opening_denoms       TEXT,   -- JSON {"b1000":n,...,"c05":n}
        closing_cash_counted REAL,
        closing_denoms       TEXT,   -- JSON
        -- snapshot inmutable al cerrar:
        total_cash           REAL,
        total_card           REAL,
        total_transfer       REAL,
        total_refunds        REAL,
        total_withdrawals    REAL,
        total_deposits       REAL,
        total_expenses       REAL,
        expected_cash        REAL,
        difference           REAL,   -- contado - esperado (+ sobrante / - faltante)
        orders_received      INTEGER,
        pieces_received      INTEGER,
        pending_generated    REAL,
        notes                TEXT,
        closing_notes        TEXT,
        created_at           TEXT NOT NULL,
        updated_at           TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_status ON cash_sessions(status);
      CREATE INDEX IF NOT EXISTS idx_sessions_opened ON cash_sessions(opened_at);

      -- cash_movements: movimientos de efectivo del turno distintos a cobros (CO6)
      --   type: 'refund' (devolución) | 'withdrawal' (retiro) | 'deposit' (ingreso) | 'expense' (gasto)
      CREATE TABLE IF NOT EXISTS cash_movements (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        cash_session_id INTEGER NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
        type            TEXT NOT NULL,
        amount          REAL NOT NULL,            -- siempre positivo; el signo lo da el tipo
        method          TEXT NOT NULL DEFAULT 'cash',
        order_id        INTEGER REFERENCES orders(id),
        note            TEXT,
        created_at      TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_movements_session ON cash_movements(cash_session_id);

      -- El dinero (pago) pertenece al corte abierto en el momento del cobro.
      ALTER TABLE payments ADD COLUMN cash_session_id INTEGER REFERENCES cash_sessions(id);
      CREATE INDEX IF NOT EXISTS idx_payments_session ON payments(cash_session_id);

      -- Corte donde se recibió el pedido (solo para KPIs operativos del turno).
      ALTER TABLE orders ADD COLUMN cash_session_id INTEGER REFERENCES cash_sessions(id);
      -- Cancelación de pedido.
      ALTER TABLE orders ADD COLUMN cancelled_at TEXT;
    `);
  },
};
