'use strict';

// ============================================================
//  Esquema completo de Bonsai Lavandería (SC1–SC8)
//  Convenciones de la familia Bonsai:
//   - soft delete con columna `archived` (0/1)
//   - fechas en UTC, formato ISO-8601 (texto)
//   - claves foráneas con cascada controlada
//   - stored_path / rutas relativas a storage/
//  Este SQL lo carga la migración 001_initial.
// ============================================================

const SCHEMA_SQL = `
-- _meta: clave/valor para control interno (schema_version, etc.)
CREATE TABLE IF NOT EXISTS _meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

-- counters: folios secuenciales atómicos (SC8)
CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,   -- ej. 'order_folio'
  value INTEGER NOT NULL DEFAULT 0
);

-- customers: clientes (SC2)
CREATE TABLE IF NOT EXISTS customers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  phone      TEXT,
  notes      TEXT,
  archived   INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_name  ON customers(name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

-- services: catálogo de productos/servicios con precio (SC3)
--   pricing_mode: 'por_kilo' | 'por_pieza' | 'por_servicio'
--   kind:         'lavado' | 'lavado_planchado' | 'planchado' | 'tintoreria'
CREATE TABLE IF NOT EXISTS services (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'lavado',
  pricing_mode TEXT NOT NULL DEFAULT 'por_kilo',
  unit_price   REAL NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  order_index  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- orders: órdenes, entidad central (SC4)
--   qr_token: token impredecible impreso como QR en el ticket; abre la salida
--   status:   'received' | 'in_process' | 'ready' | 'delivered'
CREATE TABLE IF NOT EXISTS orders (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  folio        TEXT NOT NULL UNIQUE,
  qr_token     TEXT NOT NULL UNIQUE,
  customer_id  INTEGER REFERENCES customers(id),
  received_at  TEXT NOT NULL,
  promised_at  TEXT,
  status       TEXT NOT NULL DEFAULT 'received',
  total        REAL NOT NULL DEFAULT 0,
  advance      REAL NOT NULL DEFAULT 0,
  balance      REAL NOT NULL DEFAULT 0,
  pieces_count INTEGER NOT NULL DEFAULT 0,
  total_weight REAL NOT NULL DEFAULT 0,
  notes        TEXT,
  delivered_at TEXT,
  archived     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_status   ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_promised ON orders(promised_at);

-- order_items: prendas/líneas de la orden, por peso o por pieza (SC5)
CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  service_id   INTEGER REFERENCES services(id),
  description  TEXT,
  pricing_mode TEXT NOT NULL DEFAULT 'por_kilo',
  qty          REAL NOT NULL DEFAULT 0,   -- piezas
  weight       REAL NOT NULL DEFAULT 0,   -- kg (cuando se cobra por peso)
  unit_price   REAL NOT NULL DEFAULT 0,
  subtotal     REAL NOT NULL DEFAULT 0,
  notes        TEXT
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);

-- payments: pagos — abono (anticipo) + liquidación (SC6)
--   method: 'cash' | 'card' | 'transfer'
CREATE TABLE IF NOT EXISTS payments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  amount   REAL NOT NULL,
  method   TEXT NOT NULL DEFAULT 'cash',
  paid_at  TEXT NOT NULL,
  notes    TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid  ON payments(paid_at);

-- order_events: bitácora auditable de cada orden (SC7)
--   type: 'created' | 'status_changed' | 'payment' | 'edited' | 'printed' | 'delivered'
CREATE TABLE IF NOT EXISTS order_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  from_status TEXT,
  to_status   TEXT,
  note        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_order ON order_events(order_id);
`;

module.exports = { SCHEMA_SQL };
