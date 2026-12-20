// SPDX-License-Identifier: GPL-3.0-or-later
// Migration SQL viết tay, nhúng thẳng vào bundle. KHÔNG sửa migration đã phát hành; chỉ thêm migration mới.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: /* sql */ `
CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  tax_code TEXT,
  timezone TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE roles (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE permissions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE);
CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id),
  permission_id TEXT NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  role_id TEXT NOT NULL REFERENCES roles(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE INDEX idx_users_store ON users(store_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE units (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  allow_decimal INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id),
  track_inventory INTEGER NOT NULL DEFAULT 1,
  tax_rate_bp INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, sku)
);
CREATE INDEX idx_products_store_name ON products(store_id, name);
CREATE INDEX idx_products_category ON products(category_id);

CREATE VIRTUAL TABLE products_fts USING fts5(search_text, product_id UNINDEXED, tokenize = 'trigram');

CREATE TABLE product_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  variant_code TEXT NOT NULL,
  label TEXT,
  base_unit_id TEXT NOT NULL REFERENCES units(id),
  avg_cost_minor INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (product_id, variant_code)
);
CREATE INDEX idx_variants_product ON product_variants(product_id);

CREATE TABLE product_units (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  unit_id TEXT NOT NULL REFERENCES units(id),
  factor INTEGER NOT NULL CHECK (factor >= 1),
  is_base INTEGER NOT NULL DEFAULT 0,
  retail_price_minor INTEGER NOT NULL CHECK (retail_price_minor >= 0),
  wholesale_price_minor INTEGER CHECK (wholesale_price_minor >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE (variant_id, unit_id)
);
CREATE INDEX idx_product_units_variant ON product_units(variant_id);

CREATE TABLE product_barcodes (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  product_unit_id TEXT NOT NULL REFERENCES product_units(id),
  barcode TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  is_internal INTEGER NOT NULL DEFAULT 0,
  UNIQUE (store_id, barcode)
);
CREATE INDEX idx_barcodes_unit ON product_barcodes(product_unit_id);

CREATE TABLE warehouses (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  UNIQUE (store_id, code)
);

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE customer_groups (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  price_level TEXT NOT NULL CHECK (price_level IN ('retail','wholesale')),
  UNIQUE (store_id, code)
);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  group_id TEXT REFERENCES customer_groups(id),
  credit_limit_minor INTEGER,
  debt_balance_minor INTEGER NOT NULL DEFAULT 0,
  tax_code TEXT,
  address TEXT,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_customers_phone ON customers(store_id, phone_normalized);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at INTEGER NOT NULL,
  opening_cash_minor INTEGER NOT NULL,
  closed_at INTEGER,
  expected_cash_minor INTEGER,
  counted_cash_minor INTEGER,
  diff_minor INTEGER,
  note TEXT
);
CREATE INDEX idx_shifts_status ON shifts(store_id, status);
CREATE UNIQUE INDEX uq_shifts_one_open ON shifts(store_id) WHERE status = 'open';

CREATE TABLE customer_ledger_entries (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','sale_debt','debt_payment','void_reversal','adjust')),
  source_type TEXT,
  source_id TEXT,
  amount_minor INTEGER NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ledger_customer ON customer_ledger_entries(customer_id, created_at);

CREATE TABLE debt_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  note TEXT,
  paid_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_debt_payments_shift ON debt_payments(shift_id);

CREATE TABLE stock_receipts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  supplier_id TEXT REFERENCES suppliers(id),
  receipt_no TEXT,
  status TEXT NOT NULL CHECK (status IN ('draft','confirmed','cancelled')),
  received_at INTEGER NOT NULL,
  total_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  confirmed_at INTEGER,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_receipts_status ON stock_receipts(store_id, status, created_at);

CREATE TABLE stock_receipt_items (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES stock_receipts(id),
  product_unit_id TEXT NOT NULL REFERENCES product_units(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  base_qty_milli INTEGER NOT NULL,
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  line_total_minor INTEGER NOT NULL
);
CREATE INDEX idx_receipt_items ON stock_receipt_items(receipt_id);

CREATE TABLE stock_counts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  count_no TEXT,
  category_id TEXT REFERENCES categories(id),
  status TEXT NOT NULL CHECK (status IN ('draft','confirmed','cancelled')),
  note TEXT,
  started_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE stock_count_items (
  id TEXT PRIMARY KEY,
  count_id TEXT NOT NULL REFERENCES stock_counts(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  counted_qty_milli INTEGER,
  system_qty_milli_at_confirm INTEGER,
  diff_qty_milli INTEGER,
  UNIQUE (count_id, variant_id)
);

CREATE TABLE stock_adjustments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  adj_no TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL,
  confirmed_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE stock_adjustment_items (
  id TEXT PRIMARY KEY,
  adjustment_id TEXT NOT NULL REFERENCES stock_adjustments(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  qty_delta_milli INTEGER NOT NULL,
  unit_cost_minor INTEGER NOT NULL
);

CREATE TABLE stock_balances (
  store_id TEXT NOT NULL REFERENCES stores(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  qty_on_hand_milli INTEGER NOT NULL DEFAULT 0,
  avg_cost_minor INTEGER NOT NULL DEFAULT 0,
  last_movement_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (warehouse_id, variant_id)
);

CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt','sale','sale_void','count_adjust','adjust','print_use','print_waste')),
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  qty_delta_milli INTEGER NOT NULL,
  unit_cost_minor INTEGER NOT NULL,
  balance_after_milli INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_movements_variant ON stock_movements(warehouse_id, variant_id, created_at);
CREATE INDEX idx_movements_source ON stock_movements(source_type, source_id);

CREATE TABLE draft_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT REFERENCES customers(id),
  label TEXT,
  status TEXT NOT NULL CHECK (status IN ('open','completed','cancelled')),
  note TEXT,
  order_discount_minor INTEGER NOT NULL DEFAULT 0,
  order_discount_approved_by TEXT REFERENCES users(id),
  client_ref TEXT UNIQUE,
  transfer_ref TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_drafts_status ON draft_orders(store_id, status, updated_at);

CREATE TABLE draft_order_items (
  id TEXT PRIMARY KEY,
  draft_order_id TEXT NOT NULL REFERENCES draft_orders(id),
  product_unit_id TEXT NOT NULL REFERENCES product_units(id),
  qty_milli INTEGER NOT NULL CHECK (qty_milli > 0),
  list_price_minor INTEGER NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  price_source TEXT NOT NULL CHECK (price_source IN ('list','manual')),
  price_approved_by TEXT REFERENCES users(id),
  discount_minor INTEGER NOT NULL DEFAULT 0,
  discount_approved_by TEXT REFERENCES users(id),
  sort_order INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_draft_items ON draft_order_items(draft_order_id);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  draft_order_id TEXT NOT NULL UNIQUE REFERENCES draft_orders(id),
  invoice_no TEXT NOT NULL,
  business_date TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT REFERENCES customers(id),
  customer_name_snapshot TEXT,
  gross_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL,
  total_minor INTEGER NOT NULL,
  paid_minor INTEGER NOT NULL,
  debt_minor INTEGER NOT NULL,
  change_minor INTEGER NOT NULL DEFAULT 0,
  cogs_minor INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('completed','voided')),
  note TEXT,
  sold_at INTEGER NOT NULL,
  voided_at INTEGER,
  voided_by TEXT REFERENCES users(id),
  void_reason TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  result_json TEXT NOT NULL,
  UNIQUE (store_id, invoice_no)
);
CREATE INDEX idx_sales_sold_at ON sales(store_id, sold_at);
CREATE INDEX idx_sales_shift ON sales(shift_id);
CREATE INDEX idx_sales_customer ON sales(customer_id, sold_at);

CREATE TABLE sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  variant_id TEXT NOT NULL REFERENCES product_variants(id),
  product_unit_id TEXT NOT NULL REFERENCES product_units(id),
  sku_snapshot TEXT NOT NULL,
  name_snapshot TEXT NOT NULL,
  unit_name_snapshot TEXT NOT NULL,
  factor_snapshot INTEGER NOT NULL,
  qty_milli INTEGER NOT NULL,
  base_qty_milli INTEGER NOT NULL,
  list_price_minor INTEGER NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  gross_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL,
  allocated_order_discount_minor INTEGER NOT NULL,
  line_total_minor INTEGER NOT NULL,
  cost_price_minor INTEGER NOT NULL,
  cogs_minor INTEGER NOT NULL,
  sort_order INTEGER NOT NULL
);
CREATE INDEX idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX idx_sale_items_variant ON sale_items(variant_id);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card')),
  amount_minor INTEGER NOT NULL,
  tendered_minor INTEGER,
  change_minor INTEGER NOT NULL DEFAULT 0,
  reference TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('payment','void_refund')),
  paid_at INTEGER NOT NULL
);
CREATE INDEX idx_payments_sale ON payments(sale_id);
CREATE INDEX idx_payments_shift ON payments(shift_id);

-- Dự phòng cho trả hàng (sau MVP), chưa có API
CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  reason TEXT,
  total_minor INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE refund_items (
  id TEXT PRIMARY KEY,
  refund_id TEXT NOT NULL REFERENCES refunds(id),
  sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
  qty_milli INTEGER NOT NULL,
  amount_minor INTEGER NOT NULL
);

-- Dự phòng hóa đơn điện tử (sau MVP)
CREATE TABLE einvoices (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id),
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  lookup_code TEXT,
  request_json TEXT,
  response_json TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  issued_at INTEGER
);

CREATE TABLE invoice_sequences (
  store_id TEXT NOT NULL REFERENCES stores(id),
  doc_type TEXT NOT NULL,
  business_date TEXT NOT NULL,
  last_number INTEGER NOT NULL,
  PRIMARY KEY (store_id, doc_type, business_date)
);

CREATE TABLE settings (
  store_id TEXT NOT NULL REFERENCES stores(id),
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (store_id, key)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  actor_id TEXT,
  approver_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(store_id, created_at);

CREATE TABLE outbox_events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  synced_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_outbox_pending ON outbox_events(synced_at, created_at);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  },
  {
    name: '0002_printing',
    sql: /* sql */ `
CREATE TABLE print_price_rules (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  paper_size TEXT NOT NULL CHECK (paper_size IN ('A5','A4','A3','LARGE')),
  color_mode TEXT NOT NULL CHECK (color_mode IN ('bw','color')),
  sides INTEGER NOT NULL CHECK (sides IN (1,2)),
  paper_name TEXT NOT NULL,
  paper_variant_id TEXT REFERENCES product_variants(id),
  tiers_json TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE print_finishings (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('per_copy','per_sheet','per_job')),
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  unit_cost_minor INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE print_machines (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  color_capable INTEGER NOT NULL DEFAULT 0,
  ink_cost_bw_minor INTEGER NOT NULL DEFAULT 0,
  ink_cost_color_minor INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE print_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  order_no TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('walkin','scheduled')),
  status TEXT NOT NULL CHECK (status IN ('received','proofing','queued','printing','finishing','done','delivered','cancelled')),
  customer_id TEXT REFERENCES customers(id),
  contact_name TEXT,
  contact_phone TEXT,
  search_text TEXT NOT NULL,
  rush INTEGER NOT NULL DEFAULT 0,
  needs_proof INTEGER NOT NULL DEFAULT 0,
  proof_approved_at INTEGER,
  proof_approved_by_name TEXT,
  proof_recorded_by TEXT REFERENCES users(id),
  due_at INTEGER,
  file_ref TEXT,
  file_purge_due_at INTEGER,
  file_purged_at INTEGER,
  note TEXT,
  assigned_to TEXT REFERENCES users(id),
  print_subtotal_minor INTEGER NOT NULL,
  finishing_subtotal_minor INTEGER NOT NULL,
  rush_surcharge_minor INTEGER NOT NULL DEFAULT 0,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT,
  discount_approved_by TEXT REFERENCES users(id),
  total_minor INTEGER NOT NULL,
  paid_minor INTEGER NOT NULL DEFAULT 0,
  debt_minor INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  delivered_at INTEGER,
  cancelled_at INTEGER,
  cancelled_by TEXT REFERENCES users(id),
  cancel_reason TEXT,
  UNIQUE (store_id, order_no)
);
CREATE INDEX idx_print_orders_status ON print_orders(store_id, status, due_at);
CREATE INDEX idx_print_orders_created ON print_orders(store_id, created_at);
CREATE INDEX idx_print_orders_customer ON print_orders(customer_id, created_at);

CREATE TABLE print_order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  sort_order INTEGER NOT NULL,
  rule_id TEXT NOT NULL REFERENCES print_price_rules(id),
  rule_name_snapshot TEXT NOT NULL,
  paper_size TEXT NOT NULL,
  color_mode TEXT NOT NULL,
  sides INTEGER NOT NULL,
  paper_name TEXT NOT NULL,
  paper_variant_id TEXT REFERENCES product_variants(id),
  description TEXT,
  pages INTEGER NOT NULL CHECK (pages > 0),
  copies INTEGER NOT NULL CHECK (copies > 0),
  total_pages INTEGER NOT NULL,
  sheets INTEGER NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  amount_minor INTEGER NOT NULL,
  machine_id TEXT REFERENCES print_machines(id),
  printed_copies INTEGER NOT NULL DEFAULT 0,
  delivered_copies INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_print_items_order ON print_order_items(order_id);

CREATE TABLE print_order_finishings (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  service_id TEXT NOT NULL REFERENCES print_finishings(id),
  name_snapshot TEXT NOT NULL,
  mode TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_minor INTEGER NOT NULL,
  unit_cost_minor INTEGER NOT NULL,
  amount_minor INTEGER NOT NULL,
  note TEXT
);
CREATE INDEX idx_print_fin_order ON print_order_finishings(order_id);

CREATE TABLE print_runs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  item_id TEXT NOT NULL REFERENCES print_order_items(id),
  machine_id TEXT REFERENCES print_machines(id),
  shift_id TEXT REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('print','reprint')),
  copies INTEGER NOT NULL,
  good_sheets INTEGER NOT NULL,
  spoiled_sheets INTEGER NOT NULL,
  impressions INTEGER NOT NULL,
  paper_cost_minor INTEGER NOT NULL,
  ink_cost_minor INTEGER NOT NULL,
  reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_print_runs_order ON print_runs(order_id);
CREATE INDEX idx_print_runs_machine ON print_runs(machine_id, created_at);
CREATE INDEX idx_print_runs_shift ON print_runs(shift_id);

CREATE TABLE print_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit','payment','refund')),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card')),
  amount_minor INTEGER NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_print_payments_order ON print_payments(order_id);
CREATE INDEX idx_print_payments_shift ON print_payments(shift_id);

CREATE TABLE print_deliveries (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  receiver_name TEXT,
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE print_delivery_items (
  delivery_id TEXT NOT NULL REFERENCES print_deliveries(id),
  item_id TEXT NOT NULL REFERENCES print_order_items(id),
  copies INTEGER NOT NULL CHECK (copies > 0),
  PRIMARY KEY (delivery_id, item_id)
);

CREATE TABLE print_status_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES print_orders(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_print_events_order ON print_status_events(order_id, created_at);

CREATE TABLE machine_counters (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  machine_id TEXT NOT NULL REFERENCES print_machines(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('open','close')),
  reading INTEGER NOT NULL CHECK (reading >= 0),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE (shift_id, machine_id, kind)
);
CREATE INDEX idx_counters_machine ON machine_counters(machine_id, created_at);
`,
  },
  {
    // BR-07: chốt cả bậc giá vào dòng đơn, để chỉnh số lượng (BR-14) tính lại theo bậc đã chốt, không theo bảng giá mới.
    // Dòng cũ (NULL) dùng bậc hiện hành của bảng giá như trước.
    name: '0003_print_item_tiers',
    sql: /* sql */ `
ALTER TABLE print_order_items ADD COLUMN tiers_json TEXT;
`,
  },
];
