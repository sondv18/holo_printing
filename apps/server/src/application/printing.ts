// SPDX-License-Identifier: GPL-3.0-or-later
// Tiệm in / photocopy: bảng giá theo khổ-màu-mặt-bậc số trang, gia công, đơn in lấy ngay / theo hẹn,
// ghi sản lượng (trừ tồn giấy kể cả tờ hỏng), thu tiền / cọc / ghi nợ, giao từng phần, số đếm máy theo ca.
import type { z } from 'zod';
import {
  DEFAULT_PRINT_SETTINGS,
  PRINT_STATUS_LABELS,
  PRINT_TRANSITIONS,
  businessDate,
  startOfBusinessDay,
  calcPrintLine,
  impressionsOf,
  normalizeSearch,
  rushSurcharge,
  valueOf,
  type CounterReadingInput,
  type FinishingInput,
  type MachineInput,
  type PriceRuleInput,
  type PriceTier,
  type PrintDeliveryInput,
  type PrintOrderInput,
  type PrintOrderPatchInput,
  type PrintPaymentInput,
  type PrintRunInput,
  type PrintSettings,
  type PrintStatus,
  type QuickPrintInput,
} from '@printing/shared';
import type { Row } from '../db/database.ts';
import type { Actor, AppContext } from '../core/context.ts';
import { permOrApproval } from '../core/context.ts';
import { badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { addLedger } from './partners.ts';
import { requireOpenShift, currentShift } from './shifts.ts';
import { allowNegativeStock, defaultWarehouseId, getBalance, postMovement } from './stock.ts';
import { getDiscountLimits } from './settings.ts';

// ---------------------------------------------------------------- cài đặt

export function getPrintSettings(ctx: AppContext): PrintSettings {
  return { ...DEFAULT_PRINT_SETTINGS, ...ctx.getSetting<Partial<PrintSettings>>('printSettings', {}) };
}
export function savePrintSettings(ctx: AppContext, actor: Actor, s: PrintSettings): PrintSettings {
  return ctx.db.tx(() => {
    const before = getPrintSettings(ctx);
    ctx.setSetting('printSettings', s);
    ctx.audit(actor, 'print.settings', 'settings', null, { before, after: s });
    return getPrintSettings(ctx);
  });
}

// ---------------------------------------------------------------- bảng giá

function paperVariantOf(ctx: AppContext, productId: string | null | undefined): string | null {
  if (!productId) return null;
  const v = ctx.db.get<Row>('SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.id = ? AND p.store_id = ? LIMIT 1', productId, ctx.storeId());
  if (!v) throw badRequest('Không tìm thấy sản phẩm giấy');
  return v.id as string;
}

function ruleDto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    name: r.name as string,
    paperSize: r.paper_size as string,
    colorMode: r.color_mode as string,
    sides: r.sides as 1 | 2,
    paperName: r.paper_name as string,
    paperProductId: (r.paper_product_id as string | null) ?? null,
    paperProductName: (r.paper_product_name as string | null) ?? null,
    paperStockSheets: r.paper_variant_id ? Math.floor(((r.qty_on_hand_milli as number | null) ?? 0) / 1000) : null,
    tiers: JSON.parse(r.tiers_json) as PriceTier[],
    active: !!r.active,
  };
}

export function listRules(ctx: AppContext, onlyActive = false) {
  return ctx.db
    .all<Row>(
      `SELECT r.*, p.id AS paper_product_id, p.name AS paper_product_name, b.qty_on_hand_milli
       FROM print_price_rules r
       LEFT JOIN product_variants v ON v.id = r.paper_variant_id
       LEFT JOIN products p ON p.id = v.product_id
       LEFT JOIN stock_balances b ON b.variant_id = r.paper_variant_id AND b.warehouse_id = (SELECT id FROM warehouses WHERE store_id = r.store_id AND is_default = 1)
       WHERE r.store_id = ? ${onlyActive ? 'AND r.active = 1' : ''}
       ORDER BY r.active DESC, r.code`,
      ctx.storeId(),
    )
    .map(ruleDto);
}

export function saveRule(ctx: AppContext, actor: Actor, id: string | null, input: PriceRuleInput): string {
  const tiers = [...input.tiers].sort((a, b) => a.minPages - b.minPages);
  if (new Set(tiers.map((t) => t.minPages)).size !== tiers.length) throw badRequest('Hai bậc giá trùng số trang bắt đầu');
  if (tiers[0]!.minPages !== 1) throw badRequest('Bậc giá đầu tiên phải bắt đầu từ 1 trang');
  return ctx.db.tx(() => {
    const now = ctx.now();
    const variantId = paperVariantOf(ctx, input.paperProductId);
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM print_price_rules WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Bảng giá');
      ctx.db.run(
        'UPDATE print_price_rules SET name = ?, paper_size = ?, color_mode = ?, sides = ?, paper_name = ?, paper_variant_id = ?, tiers_json = ?, active = ?, updated_at = ? WHERE id = ?',
        input.name,
        input.paperSize,
        input.colorMode,
        input.sides,
        input.paperName,
        variantId,
        JSON.stringify(tiers),
        input.active ? 1 : 0,
        now,
        id,
      );
      ctx.audit(actor, 'print.rule.update', 'print_rule', id, { before: { name: cur.name, tiers: JSON.parse(cur.tiers_json), active: !!cur.active }, after: { name: input.name, tiers, active: input.active } });
      return id;
    }
    const nid = uuidv7();
    const code = 'BG' + String(ctx.nextCounter('print_rule')).padStart(3, '0');
    ctx.db.run(
      'INSERT INTO print_price_rules(id, store_id, code, name, paper_size, color_mode, sides, paper_name, paper_variant_id, tiers_json, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      nid,
      ctx.storeId(),
      code,
      input.name,
      input.paperSize,
      input.colorMode,
      input.sides,
      input.paperName,
      variantId,
      JSON.stringify(tiers),
      input.active ? 1 : 0,
      now,
      now,
    );
    ctx.audit(actor, 'print.rule.create', 'print_rule', nid, { code, tiers });
    return nid;
  });
}

export function listFinishings(ctx: AppContext, onlyActive = false) {
  return ctx.db
    .all<Row>(`SELECT * FROM print_finishings WHERE store_id = ? ${onlyActive ? 'AND active = 1' : ''} ORDER BY active DESC, name`, ctx.storeId())
    .map((r) => ({ id: r.id as string, name: r.name as string, mode: r.mode as string, unitPriceMinor: r.unit_price_minor as number, unitCostMinor: r.unit_cost_minor as number, active: !!r.active }));
}

export function saveFinishing(ctx: AppContext, actor: Actor, id: string | null, input: FinishingInput): string {
  return ctx.db.tx(() => {
    const now = ctx.now();
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM print_finishings WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Dịch vụ gia công');
      ctx.db.run(
        'UPDATE print_finishings SET name = ?, mode = ?, unit_price_minor = ?, unit_cost_minor = ?, active = ?, updated_at = ? WHERE id = ?',
        input.name,
        input.mode,
        input.unitPriceMinor,
        input.unitCostMinor,
        input.active ? 1 : 0,
        now,
        id,
      );
      ctx.audit(actor, 'print.finishing.update', 'print_finishing', id, { before: { price: cur.unit_price_minor }, after: { price: input.unitPriceMinor } });
      return id;
    }
    const nid = uuidv7();
    ctx.db.run(
      'INSERT INTO print_finishings(id, store_id, name, mode, unit_price_minor, unit_cost_minor, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
      nid,
      ctx.storeId(),
      input.name,
      input.mode,
      input.unitPriceMinor,
      input.unitCostMinor,
      input.active ? 1 : 0,
      now,
      now,
    );
    ctx.audit(actor, 'print.finishing.create', 'print_finishing', nid, { name: input.name });
    return nid;
  });
}

export function listMachines(ctx: AppContext, onlyActive = false) {
  return ctx.db
    .all<Row>(`SELECT * FROM print_machines WHERE store_id = ? ${onlyActive ? 'AND active = 1' : ''} ORDER BY active DESC, code`, ctx.storeId())
    .map((r) => ({
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      colorCapable: !!r.color_capable,
      inkCostBwMinor: r.ink_cost_bw_minor as number,
      inkCostColorMinor: r.ink_cost_color_minor as number,
      active: !!r.active,
    }));
}

export function saveMachine(ctx: AppContext, actor: Actor, id: string | null, input: MachineInput): string {
  return ctx.db.tx(() => {
    if (id) {
      const cur = ctx.db.get<Row>('SELECT id FROM print_machines WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Máy in');
      ctx.db.run(
        'UPDATE print_machines SET name = ?, color_capable = ?, ink_cost_bw_minor = ?, ink_cost_color_minor = ?, active = ? WHERE id = ?',
        input.name,
        input.colorCapable ? 1 : 0,
        input.inkCostBwMinor,
        input.inkCostColorMinor,
        input.active ? 1 : 0,
        id,
      );
      ctx.audit(actor, 'print.machine.update', 'print_machine', id, input);
      return id;
    }
    const nid = uuidv7();
    const code = 'M' + String(ctx.nextCounter('print_machine')).padStart(2, '0');
    ctx.db.run(
      'INSERT INTO print_machines(id, store_id, code, name, color_capable, ink_cost_bw_minor, ink_cost_color_minor, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      nid,
      ctx.storeId(),
      code,
      input.name,
      input.colorCapable ? 1 : 0,
      input.inkCostBwMinor,
      input.inkCostColorMinor,
      input.active ? 1 : 0,
      ctx.now(),
    );
    ctx.audit(actor, 'print.machine.create', 'print_machine', nid, { code, name: input.name });
    return nid;
  });
}

// ---------------------------------------------------------------- tính giá

interface BuiltItem {
  rule: Row;
  description: string | null;
  pages: number;
  copies: number;
  totalPages: number;
  sheets: number;
  unitPriceMinor: number;
  amountMinor: number;
  machineId: string | null;
  spoiledSheets: number;
}
interface BuiltFinishing {
  service: Row;
  qty: number;
  amountMinor: number;
  note: string | null;
}
export interface Quote {
  items: BuiltItem[];
  finishings: BuiltFinishing[];
  printSubtotalMinor: number;
  finishingSubtotalMinor: number;
  rushSurchargeMinor: number;
  discountMinor: number;
  totalMinor: number;
}

function machineRow(ctx: AppContext, id: string): Row {
  const m = ctx.db.get<Row>('SELECT * FROM print_machines WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!m) throw notFound('Máy in');
  if (!m.active) throw conflict('MACHINE_INACTIVE', `Máy ${m.name} đang ngừng dùng`);
  return m;
}

function assertMachineFits(m: Row, colorMode: string): void {
  if (colorMode === 'color' && !m.color_capable) throw conflict('MACHINE_NO_COLOR', `Máy ${m.name} không in màu`);
}

/** BR-01..05: tính giá toàn đơn từ bảng giá hiện hành (giá chốt vào đơn, đổi bảng giá sau không ảnh hưởng). */
export function buildQuote(ctx: AppContext, input: Pick<PrintOrderInput, 'items' | 'finishings' | 'rush' | 'discountMinor'>): Quote {
  const items: BuiltItem[] = input.items.map((it) => {
    const rule = ctx.db.get<Row>('SELECT * FROM print_price_rules WHERE id = ? AND store_id = ?', it.ruleId, ctx.storeId());
    if (!rule) throw notFound('Bảng giá');
    if (!rule.active) throw conflict('RULE_INACTIVE', `Bảng giá ${rule.name} đang ngừng áp dụng`);
    if (it.machineId) assertMachineFits(machineRow(ctx, it.machineId), rule.color_mode);
    const c = calcPrintLine({ pages: it.pages, copies: it.copies, sides: rule.sides as 1 | 2, tiers: JSON.parse(rule.tiers_json) });
    return {
      rule,
      description: it.description ?? null,
      pages: it.pages,
      copies: it.copies,
      totalPages: c.totalPages,
      sheets: c.sheets,
      unitPriceMinor: c.unitPriceMinor,
      amountMinor: c.amountMinor,
      machineId: it.machineId ?? null,
      spoiledSheets: it.spoiledSheets ?? 0,
    };
  });
  const finishings: BuiltFinishing[] = (input.finishings ?? []).map((f) => {
    const s = ctx.db.get<Row>('SELECT * FROM print_finishings WHERE id = ? AND store_id = ?', f.serviceId, ctx.storeId());
    if (!s) throw notFound('Dịch vụ gia công');
    if (!s.active) throw conflict('FINISHING_INACTIVE', `Dịch vụ ${s.name} đang ngừng`);
    return { service: s, qty: f.qty, amountMinor: s.unit_price_minor * f.qty, note: f.note ?? null };
  });
  const printSubtotalMinor = items.reduce((a, x) => a + x.amountMinor, 0);
  const finishingSubtotalMinor = finishings.reduce((a, x) => a + x.amountMinor, 0);
  const rushSurchargeMinor = input.rush ? rushSurcharge(printSubtotalMinor + finishingSubtotalMinor, getPrintSettings(ctx).rushSurchargeBp) : 0;
  const gross = printSubtotalMinor + finishingSubtotalMinor + rushSurchargeMinor;
  const discountMinor = input.discountMinor ?? 0;
  if (discountMinor > gross) throw badRequest('Giảm giá vượt tổng tiền đơn');
  return { items, finishings, printSubtotalMinor, finishingSubtotalMinor, rushSurchargeMinor, discountMinor, totalMinor: gross - discountMinor };
}

/** BR-06: giảm giá phải có lý do; vượt hạn mức của vai trò thì cần người có quyền print.adjust duyệt PIN. */
function checkDiscount(ctx: AppContext, actor: Actor, q: Quote, reason: string | null | undefined, token: string | null | undefined): string | null {
  if (q.discountMinor <= 0) return null;
  if (!actor.permissions.has('sales.discount') && !actor.permissions.has('print.adjust')) throw forbidden('Bạn không có quyền giảm giá');
  if (!reason?.trim()) throw badRequest('Giảm giá phải ghi lý do');
  const gross = q.totalMinor + q.discountMinor;
  const lim = getDiscountLimits(ctx)[actor.role] ?? { orderBp: 0, maxOrderMinor: 0, lineBp: 0 };
  const within = (lim.orderBp === null || q.discountMinor * 10000 <= lim.orderBp * gross) && (lim.maxOrderMinor === null || q.discountMinor <= lim.maxOrderMinor);
  if (within) return null;
  return permOrApproval(ctx, actor, 'print.adjust', token, 'Giảm giá vượt hạn mức, cần quản lý duyệt');
}

// ---------------------------------------------------------------- đơn in

function orderRow(ctx: AppContext, id: string): Row {
  const o = ctx.db.get<Row>('SELECT * FROM print_orders WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!o) throw notFound('Đơn in');
  return o;
}

function event(ctx: AppContext, actor: Actor, orderId: string, from: string | null, to: string, note?: string | null): void {
  ctx.db.run('INSERT INTO print_status_events(id, order_id, from_status, to_status, note, actor_id, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), orderId, from, to, note ?? null, actor.userId, ctx.now());
}

function idemGet(ctx: AppContext, key: string | null | undefined, scope: string): unknown | null {
  if (!key) return null;
  const r = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', key, scope);
  return r ? JSON.parse(r.result_json) : null;
}
function idemPut(ctx: AppContext, key: string | null | undefined, scope: string, result: unknown): void {
  if (!key) return;
  ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', key, scope, JSON.stringify(result), ctx.now());
}

function insertOrder(ctx: AppContext, actor: Actor, kind: 'walkin' | 'scheduled', status: PrintStatus, input: PrintOrderInput, q: Quote, approver: string | null): string {
  const id = uuidv7();
  const now = ctx.now();
  const orderNo = ctx.nextDocNo(kind === 'walkin' ? 'IN' : 'DH', now);
  let customerName = '';
  if (input.customerId) {
    const c = ctx.db.get<Row>('SELECT name, phone FROM customers WHERE id = ? AND store_id = ?', input.customerId, ctx.storeId());
    if (!c) throw notFound('Khách hàng');
    customerName = `${c.name} ${c.phone ?? ''}`;
  }
  if (input.assignedTo && !ctx.db.get<Row>('SELECT id FROM users WHERE id = ? AND active = 1', input.assignedTo)) throw notFound('Nhân viên');
  ctx.db.run(
    `INSERT INTO print_orders(id, store_id, order_no, kind, status, customer_id, contact_name, contact_phone, search_text, rush, needs_proof, due_at, file_ref, note, assigned_to,
       print_subtotal_minor, finishing_subtotal_minor, rush_surcharge_minor, discount_minor, discount_reason, discount_approved_by, total_minor, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    ctx.storeId(),
    orderNo,
    kind,
    status,
    input.customerId ?? null,
    input.contactName ?? null,
    input.contactPhone ?? null,
    normalizeSearch(`${orderNo} ${customerName} ${input.contactName ?? ''} ${input.contactPhone ?? ''} ${input.fileRef ?? ''}`),
    input.rush ? 1 : 0,
    input.needsProof ? 1 : 0,
    input.dueAt ?? null,
    input.fileRef ?? null,
    input.note ?? null,
    input.assignedTo ?? null,
    q.printSubtotalMinor,
    q.finishingSubtotalMinor,
    q.rushSurchargeMinor,
    q.discountMinor,
    q.discountMinor > 0 ? (input.discountReason ?? null) : null,
    approver,
    q.totalMinor,
    actor.userId,
    now,
    now,
  );
  q.items.forEach((it, i) => {
    ctx.db.run(
      `INSERT INTO print_order_items(id, order_id, sort_order, rule_id, rule_name_snapshot, paper_size, color_mode, sides, paper_name, paper_variant_id, description,
         pages, copies, total_pages, sheets, unit_price_minor, amount_minor, machine_id, tiers_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      uuidv7(),
      id,
      i,
      it.rule.id,
      it.rule.name,
      it.rule.paper_size,
      it.rule.color_mode,
      it.rule.sides,
      it.rule.paper_name,
      it.rule.paper_variant_id,
      it.description,
      it.pages,
      it.copies,
      it.totalPages,
      it.sheets,
      it.unitPriceMinor,
      it.amountMinor,
      it.machineId,
      it.rule.tiers_json,
    );
  });
  for (const f of q.finishings) {
    ctx.db.run(
      'INSERT INTO print_order_finishings(id, order_id, service_id, name_snapshot, mode, qty, unit_price_minor, unit_cost_minor, amount_minor, note) VALUES (?,?,?,?,?,?,?,?,?,?)',
      uuidv7(),
      id,
      f.service.id,
      f.service.name,
      f.service.mode,
      f.qty,
      f.service.unit_price_minor,
      f.service.unit_cost_minor,
      f.amountMinor,
      f.note,
    );
  }
  event(ctx, actor, id, null, status);
  ctx.audit(actor, 'print.order.create', 'print_order', id, { orderNo, kind, total: q.totalMinor, discount: q.discountMinor, discountReason: input.discountReason ?? null }, approver);
  ctx.touchTxnTime(now);
  return id;
}

/** Đơn in theo hẹn: nhận file, chờ duyệt mẫu (nếu cần) hoặc chờ in. Chống gửi trùng bằng Idempotency-Key. */
export function createOrder(ctx: AppContext, actor: Actor, input: PrintOrderInput, idempotencyKey: string | null, approvalToken?: string | null) {
  return ctx.db.tx(() => {
    const prev = idemGet(ctx, idempotencyKey, 'print_order');
    if (prev) return prev as { id: string; orderNo: string };
    const q = buildQuote(ctx, input);
    const approver = checkDiscount(ctx, actor, q, input.discountReason, approvalToken);
    const id = insertOrder(ctx, actor, 'scheduled', 'received', input, q, approver);
    const result = { id, orderNo: orderRow(ctx, id).order_no as string };
    idemPut(ctx, idempotencyKey, 'print_order', result);
    return result;
  });
}

function checkCredit(ctx: AppContext, actor: Actor, customerId: string | null, amount: number, token: string | null | undefined): string | null {
  if (amount <= 0) return null;
  if (!customerId) throw badRequest('Ghi nợ phải chọn khách hàng');
  if (!actor.permissions.has('debt.sell')) throw forbidden('Bạn không có quyền ghi nợ');
  const c = ctx.db.get<Row>('SELECT name, debt_balance_minor, credit_limit_minor, active FROM customers WHERE id = ?', customerId)!;
  if (c.credit_limit_minor !== null && c.debt_balance_minor + amount > c.credit_limit_minor) {
    return permOrApproval(ctx, actor, 'debt.override_limit', token, `Nợ của ${c.name} sẽ vượt hạn mức, cần quản lý duyệt`);
  }
  return null;
}

function addPaymentRow(ctx: AppContext, actor: Actor, orderId: string, shiftId: string, kind: 'deposit' | 'payment' | 'refund', method: string, amount: number, note: string | null): void {
  ctx.db.run(
    'INSERT INTO print_payments(id, store_id, order_id, shift_id, kind, method, amount_minor, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    ctx.storeId(),
    orderId,
    shiftId,
    kind,
    method,
    amount,
    note,
    actor.userId,
    ctx.now(),
  );
  ctx.db.run('UPDATE print_orders SET paid_minor = paid_minor + ?, updated_at = ? WHERE id = ?', amount, ctx.now(), orderId);
}

/** Đơn lấy ngay tại quầy: tính giá, ghi sản lượng, trừ giấy, thu tiền trong một giao dịch. */
export function quickPrint(ctx: AppContext, actor: Actor, input: QuickPrintInput, idempotencyKey: string, approvalToken?: string | null) {
  if (!idempotencyKey || idempotencyKey.length < 8) throw badRequest('Thiếu Idempotency-Key');
  return ctx.db.tx(() => {
    const prev = idemGet(ctx, idempotencyKey, 'print_quick');
    if (prev) return prev as { id: string; orderNo: string; totalMinor: number };
    const shift = requireOpenShift(ctx);
    const q = buildQuote(ctx, input);
    const approver = checkDiscount(ctx, actor, q, input.discountReason, approvalToken);
    const paid = input.payments.reduce((a, p) => a + p.amountMinor, 0);
    // BR-15: tiền thu + ghi nợ phải đúng bằng tổng đơn
    if (paid + input.debtMinor !== q.totalMinor) throw badRequest('Tiền thu và ghi nợ chưa khớp tổng đơn', { totalMinor: q.totalMinor, paid, debt: input.debtMinor });
    const debtApprover = checkCredit(ctx, actor, input.customerId ?? null, input.debtMinor, approvalToken);
    const id = insertOrder(ctx, actor, 'walkin', 'delivered', input, q, approver ?? debtApprover);
    const items = ctx.db.all<Row>('SELECT * FROM print_order_items WHERE order_id = ? ORDER BY sort_order', id);
    items.forEach((it, i) => {
      recordRunTx(ctx, actor, orderRow(ctx, id), it, { machineId: q.items[i]!.machineId, kind: 'print', copies: it.copies, spoiledSheets: q.items[i]!.spoiledSheets, reason: null }, shift.id);
    });
    ctx.db.run('UPDATE print_order_items SET delivered_copies = copies WHERE order_id = ?', id);
    for (const p of input.payments) addPaymentRow(ctx, actor, id, shift.id, 'payment', p.method, p.amountMinor, null);
    if (input.debtMinor > 0) {
      const o = orderRow(ctx, id);
      addLedger(ctx, actor, input.customerId!, 'sale_debt', 'print_order', id, input.debtMinor, shift.id, `Nợ đơn in ${o.order_no}`);
      ctx.db.run('UPDATE print_orders SET debt_minor = ? WHERE id = ?', input.debtMinor, id);
    }
    const now = ctx.now();
    const days = getPrintSettings(ctx).fileRetentionDays;
    ctx.db.run(
      'UPDATE print_orders SET completed_at = ?, delivered_at = ?, file_purge_due_at = CASE WHEN file_ref IS NOT NULL THEN ? END WHERE id = ?',
      now,
      now,
      now + days * 86_400_000,
      id,
    );
    const result = { id, orderNo: orderRow(ctx, id).order_no as string, totalMinor: q.totalMinor };
    idemPut(ctx, idempotencyKey, 'print_quick', result);
    return result;
  });
}

export function getOrder(ctx: AppContext, id: string) {
  const o = ctx.db.get<Row>(
    `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone, c.debt_balance_minor, c.credit_limit_minor,
        a.full_name AS assigned_name, u.full_name AS created_name
     FROM print_orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users a ON a.id = o.assigned_to JOIN users u ON u.id = o.created_by
     WHERE o.id = ? AND o.store_id = ?`,
    id,
    ctx.storeId(),
  );
  if (!o) throw notFound('Đơn in');
  const items = ctx.db
    .all<Row>('SELECT i.*, m.name AS machine_name FROM print_order_items i LEFT JOIN print_machines m ON m.id = i.machine_id WHERE i.order_id = ? ORDER BY i.sort_order', id)
    .map((i) => ({
      id: i.id as string,
      ruleId: i.rule_id as string,
      ruleName: i.rule_name_snapshot as string,
      paperSize: i.paper_size as string,
      colorMode: i.color_mode as string,
      sides: i.sides as number,
      paperName: i.paper_name as string,
      description: i.description as string | null,
      pages: i.pages as number,
      copies: i.copies as number,
      totalPages: i.total_pages as number,
      sheets: i.sheets as number,
      unitPriceMinor: i.unit_price_minor as number,
      amountMinor: i.amount_minor as number,
      machineId: i.machine_id as string | null,
      machineName: i.machine_name as string | null,
      printedCopies: i.printed_copies as number,
      deliveredCopies: i.delivered_copies as number,
    }));
  const finishings = ctx.db.all<Row>('SELECT * FROM print_order_finishings WHERE order_id = ?', id).map((f) => ({
    id: f.id as string,
    serviceId: f.service_id as string,
    name: f.name_snapshot as string,
    mode: f.mode as string,
    qty: f.qty as number,
    unitPriceMinor: f.unit_price_minor as number,
    amountMinor: f.amount_minor as number,
    note: f.note as string | null,
  }));
  const runs = ctx.db
    .all<Row>(
      `SELECT r.*, m.name AS machine_name, u.full_name AS created_name FROM print_runs r LEFT JOIN print_machines m ON m.id = r.machine_id JOIN users u ON u.id = r.created_by
       WHERE r.order_id = ? ORDER BY r.created_at`,
      id,
    )
    .map((r) => ({
      id: r.id as string,
      itemId: r.item_id as string,
      kind: r.kind as string,
      machineName: r.machine_name as string | null,
      copies: r.copies as number,
      goodSheets: r.good_sheets as number,
      spoiledSheets: r.spoiled_sheets as number,
      impressions: r.impressions as number,
      paperCostMinor: r.paper_cost_minor as number,
      inkCostMinor: r.ink_cost_minor as number,
      reason: r.reason as string | null,
      createdName: r.created_name as string,
      createdAt: r.created_at as number,
    }));
  const payments = ctx.db
    .all<Row>('SELECT p.*, u.full_name AS created_name FROM print_payments p JOIN users u ON u.id = p.created_by WHERE p.order_id = ? ORDER BY p.created_at', id)
    .map((p) => ({ id: p.id as string, kind: p.kind as string, method: p.method as string, amountMinor: p.amount_minor as number, note: p.note as string | null, createdName: p.created_name as string, createdAt: p.created_at as number }));
  const deliveries = ctx.db.all<Row>('SELECT d.*, u.full_name AS created_name FROM print_deliveries d JOIN users u ON u.id = d.created_by WHERE d.order_id = ? ORDER BY d.created_at', id).map((d) => ({
    id: d.id as string,
    receiverName: d.receiver_name as string | null,
    note: d.note as string | null,
    createdName: d.created_name as string,
    createdAt: d.created_at as number,
    items: ctx.db.all<Row>('SELECT item_id, copies FROM print_delivery_items WHERE delivery_id = ?', d.id).map((x) => ({ itemId: x.item_id as string, copies: x.copies as number })),
  }));
  const events = ctx.db
    .all<Row>('SELECT e.*, u.full_name AS actor_name FROM print_status_events e JOIN users u ON u.id = e.actor_id WHERE e.order_id = ? ORDER BY e.created_at, e.id', id)
    .map((e) => ({ from: e.from_status as string | null, to: e.to_status as string, note: e.note as string | null, actorName: e.actor_name as string, at: e.created_at as number }));
  const cost = runs.reduce((a, r) => a + r.paperCostMinor + r.inkCostMinor, 0) + ctx.db.get<Row>('SELECT COALESCE(SUM(unit_cost_minor * qty), 0) AS c FROM print_order_finishings WHERE order_id = ?', id)!.c;
  return {
    id: o.id as string,
    orderNo: o.order_no as string,
    kind: o.kind as 'walkin' | 'scheduled',
    status: o.status as PrintStatus,
    customer: o.customer_id ? { id: o.customer_id as string, name: o.customer_name as string, phone: o.customer_phone as string | null, debtBalanceMinor: o.debt_balance_minor as number, creditLimitMinor: o.credit_limit_minor as number | null } : null,
    contactName: o.contact_name as string | null,
    contactPhone: o.contact_phone as string | null,
    rush: !!o.rush,
    needsProof: !!o.needs_proof,
    proofApprovedAt: o.proof_approved_at as number | null,
    proofApprovedByName: o.proof_approved_by_name as string | null,
    dueAt: o.due_at as number | null,
    fileRef: o.file_ref as string | null,
    filePurgeDueAt: o.file_purge_due_at as number | null,
    filePurgedAt: o.file_purged_at as number | null,
    note: o.note as string | null,
    assignedTo: o.assigned_to as string | null,
    assignedName: o.assigned_name as string | null,
    createdName: o.created_name as string,
    printSubtotalMinor: o.print_subtotal_minor as number,
    finishingSubtotalMinor: o.finishing_subtotal_minor as number,
    rushSurchargeMinor: o.rush_surcharge_minor as number,
    discountMinor: o.discount_minor as number,
    discountReason: o.discount_reason as string | null,
    totalMinor: o.total_minor as number,
    paidMinor: o.paid_minor as number,
    debtMinor: o.debt_minor as number,
    balanceMinor: (o.total_minor as number) - (o.paid_minor as number) - (o.debt_minor as number),
    costMinor: cost as number,
    createdAt: o.created_at as number,
    completedAt: o.completed_at as number | null,
    deliveredAt: o.delivered_at as number | null,
    cancelledAt: o.cancelled_at as number | null,
    cancelReason: o.cancel_reason as string | null,
    items,
    finishings,
    runs,
    payments,
    deliveries,
    events,
  };
}
export type PrintOrderDto = ReturnType<typeof getOrder>;

export function listOrders(
  ctx: AppContext,
  f: { status?: string; q?: string; kind?: string; rush?: boolean; overdue?: boolean; customerId?: string; from?: number; to?: number; limit?: number; offset?: number },
) {
  const where: string[] = ['o.store_id = ?'];
  const args: (string | number)[] = [ctx.storeId()];
  if (f.status === 'active') where.push("o.status NOT IN ('delivered','cancelled')");
  else if (f.status) {
    where.push('o.status = ?');
    args.push(f.status);
  }
  if (f.kind) {
    where.push('o.kind = ?');
    args.push(f.kind);
  }
  if (f.rush) where.push('o.rush = 1');
  if (f.overdue) {
    where.push("o.due_at IS NOT NULL AND o.due_at < ? AND o.status NOT IN ('done','delivered','cancelled')");
    args.push(ctx.now());
  }
  if (f.customerId) {
    where.push('o.customer_id = ?');
    args.push(f.customerId);
  }
  if (f.from !== undefined && f.to !== undefined) {
    where.push('o.created_at >= ? AND o.created_at < ?');
    args.push(f.from, f.to);
  }
  if (f.q?.trim()) {
    where.push('o.search_text LIKE ?');
    args.push(`%${normalizeSearch(f.q)}%`);
  }
  const w = where.join(' AND ');
  const total = ctx.db.get<Row>(`SELECT COUNT(*) AS n FROM print_orders o WHERE ${w}`, ...args)!.n as number;
  const rows = ctx.db
    .all<Row>(
      `SELECT o.*, c.name AS customer_name, a.full_name AS assigned_name,
         (SELECT COALESCE(SUM(copies),0) FROM print_order_items WHERE order_id = o.id) AS copies,
         (SELECT COALESCE(SUM(printed_copies),0) FROM print_order_items WHERE order_id = o.id) AS printed
       FROM print_orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users a ON a.id = o.assigned_to
       WHERE ${w}
       ORDER BY CASE WHEN o.status IN ('delivered','cancelled') THEN 1 ELSE 0 END, o.rush DESC, COALESCE(o.due_at, o.created_at) ${f.status === 'active' ? 'ASC' : 'DESC'}
       LIMIT ? OFFSET ?`,
      ...args,
      f.limit ?? 50,
      f.offset ?? 0,
    )
    .map((o) => ({
      id: o.id as string,
      orderNo: o.order_no as string,
      kind: o.kind as string,
      status: o.status as PrintStatus,
      customerName: (o.customer_name as string | null) ?? (o.contact_name as string | null),
      rush: !!o.rush,
      dueAt: o.due_at as number | null,
      assignedName: o.assigned_name as string | null,
      totalMinor: o.total_minor as number,
      paidMinor: o.paid_minor as number,
      debtMinor: o.debt_minor as number,
      balanceMinor: (o.total_minor as number) - (o.paid_minor as number) - (o.debt_minor as number),
      copies: o.copies as number,
      printedCopies: o.printed as number,
      createdAt: o.created_at as number,
      overdue: o.due_at !== null && (o.due_at as number) < ctx.now() && !['done', 'delivered', 'cancelled'].includes(o.status as string),
    }));
  return { total, rows };
}

export function patchOrder(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof PrintOrderPatchInput>) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, id);
    if (o.status === 'delivered' || o.status === 'cancelled') throw conflict('ORDER_CLOSED', 'Đơn đã giao hoặc đã hủy, không sửa được');
    const sets: string[] = [];
    const args: (string | number | null)[] = [];
    const changes: Record<string, unknown> = {};
    if (input.assignedTo !== undefined) {
      if (input.assignedTo && !ctx.db.get<Row>('SELECT id FROM users WHERE id = ? AND active = 1', input.assignedTo)) throw notFound('Nhân viên');
      sets.push('assigned_to = ?');
      args.push(input.assignedTo);
      changes.assignedTo = [o.assigned_to, input.assignedTo];
    }
    if (input.dueAt !== undefined) {
      sets.push('due_at = ?');
      args.push(input.dueAt);
      changes.dueAt = [o.due_at, input.dueAt];
    }
    if (input.note !== undefined) {
      sets.push('note = ?');
      args.push(input.note);
    }
    if (input.fileRef !== undefined) {
      sets.push('file_ref = ?');
      args.push(input.fileRef);
    }
    if (input.rush !== undefined && !!o.rush !== input.rush) {
      // BR-05: bật/tắt gấp tính lại phụ thu trước khi in
      if (!['received', 'proofing', 'queued'].includes(o.status)) throw conflict('ORDER_IN_PRODUCTION', 'Đơn đã vào in, không đổi được mức gấp');
      const surcharge = input.rush ? rushSurcharge(o.print_subtotal_minor + o.finishing_subtotal_minor, getPrintSettings(ctx).rushSurchargeBp) : 0;
      sets.push('rush = ?', 'rush_surcharge_minor = ?', 'total_minor = ?');
      args.push(input.rush ? 1 : 0, surcharge, o.print_subtotal_minor + o.finishing_subtotal_minor + surcharge - o.discount_minor);
      changes.rush = [!!o.rush, input.rush];
    }
    if (!sets.length) return getOrder(ctx, id);
    sets.push('updated_at = ?');
    args.push(ctx.now());
    ctx.db.run(`UPDATE print_orders SET ${sets.join(', ')} WHERE id = ?`, ...args, id);
    ctx.audit(actor, 'print.order.update', 'print_order', id, changes);
    return getOrder(ctx, id);
  });
}

/** BR-08/09/10: chuyển trạng thái theo luồng; duyệt mẫu trước khi in; xong khi in đủ số bản. */
export function setStatus(ctx: AppContext, actor: Actor, id: string, to: PrintStatus, note?: string | null) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, id);
    const from = o.status as PrintStatus;
    if (to === 'cancelled') throw badRequest('Dùng chức năng hủy đơn');
    if (to === 'delivered') throw badRequest('Dùng chức năng giao hàng');
    if (!PRINT_TRANSITIONS[from].includes(to))
      throw conflict('BAD_TRANSITION', `Không chuyển được từ ${PRINT_STATUS_LABELS[from]} sang ${PRINT_STATUS_LABELS[to]}`, { from, to });
    if (to === 'queued' && o.needs_proof && !o.proof_approved_at) throw conflict('PROOF_REQUIRED', 'Đơn cần khách duyệt mẫu trước khi in');
    if (to === 'done') {
      const left = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM print_order_items WHERE order_id = ? AND printed_copies < copies', id)!.n as number;
      if (left > 0) throw conflict('NOT_FULLY_PRINTED', 'Còn dòng chưa in đủ số bản');
    }
    ctx.db.run('UPDATE print_orders SET status = ?, updated_at = ?, completed_at = CASE WHEN ? = \'done\' THEN ? ELSE completed_at END WHERE id = ?', to, ctx.now(), to, ctx.now(), id);
    event(ctx, actor, id, from, to, note);
    ctx.audit(actor, 'print.order.status', 'print_order', id, { from, to, note: note ?? null });
    return getOrder(ctx, id);
  });
}

/** BR-09: ghi nhận khách duyệt mẫu (tên người duyệt), chuyển sang chờ in. */
export function approveProof(ctx: AppContext, actor: Actor, id: string, approvedByName: string, note?: string | null) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, id);
    if (o.status !== 'proofing' && o.status !== 'received') throw conflict('BAD_TRANSITION', 'Đơn không ở bước duyệt mẫu');
    ctx.db.run('UPDATE print_orders SET proof_approved_at = ?, proof_approved_by_name = ?, proof_recorded_by = ?, status = \'queued\', updated_at = ? WHERE id = ?', ctx.now(), approvedByName, actor.userId, ctx.now(), id);
    event(ctx, actor, id, o.status, 'queued', `Duyệt mẫu: ${approvedByName}${note ? ' · ' + note : ''}`);
    ctx.audit(actor, 'print.order.proof_approved', 'print_order', id, { approvedByName, note: note ?? null });
    return getOrder(ctx, id);
  });
}

/** Ghi sản lượng một lần in: trừ giấy theo tờ đạt + tờ hỏng, tính số mặt in, chi phí giấy/mực. */
function recordRunTx(
  ctx: AppContext,
  actor: Actor,
  o: Row,
  it: Row,
  input: { machineId: string | null | undefined; kind: 'print' | 'reprint'; copies: number; spoiledSheets: number; reason: string | null | undefined },
  shiftId: string | null,
): string {
  const machine = input.machineId ? machineRow(ctx, input.machineId) : it.machine_id ? machineRow(ctx, it.machine_id) : null;
  if (machine) assertMachineFits(machine, it.color_mode);
  if (input.copies === 0 && input.spoiledSheets === 0) throw badRequest('Nhập số bản in hoặc số tờ hỏng');
  if (input.kind === 'print' && it.printed_copies + input.copies > it.copies) throw conflict('OVER_PRINT', `Dòng này chỉ còn ${it.copies - it.printed_copies} bản chưa in`);
  // BR-13: in lại / hao hụt phải có lý do
  if (input.kind === 'reprint' && !input.reason?.trim()) throw badRequest('In lại phải ghi lý do');
  const perCopy = Math.ceil(it.pages / it.sides);
  const goodSheets = perCopy * input.copies;
  const impressions = impressionsOf(it.pages, input.copies, input.spoiledSheets, it.sides as 1 | 2);
  const runId = uuidv7();
  let paperCost = 0;
  if (it.paper_variant_id) {
    const wh = defaultWarehouseId(ctx);
    const need = (goodSheets + input.spoiledSheets) * 1000;
    // BR-11: không đủ giấy thì chặn (trừ khi cài đặt cho phép tồn âm)
    if (!allowNegativeStock(ctx) && getBalance(ctx, wh, it.paper_variant_id).qty < need) {
      throw conflict('INSUFFICIENT_STOCK', `Không đủ giấy ${it.paper_name} trong kho`, { needSheets: need / 1000 });
    }
    // bản in lại tính là hao hụt (không thu tiền)
    const useType = input.kind === 'reprint' ? 'print_waste' : 'print_use';
    if (goodSheets > 0) {
      const r = postMovement(ctx, { warehouseId: wh, variantId: it.paper_variant_id, type: useType, sourceType: 'print_run', sourceId: runId, qtyDeltaMilli: -goodSheets * 1000 });
      paperCost += valueOf(goodSheets * 1000, r.unitCostMinor);
    }
    if (input.spoiledSheets > 0) {
      const r = postMovement(ctx, { warehouseId: wh, variantId: it.paper_variant_id, type: 'print_waste', sourceType: 'print_run', sourceId: runId, qtyDeltaMilli: -input.spoiledSheets * 1000 });
      paperCost += valueOf(input.spoiledSheets * 1000, r.unitCostMinor);
    }
  }
  const inkCost = machine ? impressions * (it.color_mode === 'color' ? machine.ink_cost_color_minor : machine.ink_cost_bw_minor) : 0;
  ctx.db.run(
    `INSERT INTO print_runs(id, store_id, order_id, item_id, machine_id, shift_id, kind, copies, good_sheets, spoiled_sheets, impressions, paper_cost_minor, ink_cost_minor, reason, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    runId,
    ctx.storeId(),
    o.id,
    it.id,
    machine?.id ?? null,
    shiftId,
    input.kind,
    input.copies,
    goodSheets,
    input.spoiledSheets,
    impressions,
    paperCost,
    inkCost,
    input.reason ?? null,
    actor.userId,
    ctx.now(),
  );
  if (input.kind === 'print') ctx.db.run('UPDATE print_order_items SET printed_copies = printed_copies + ? WHERE id = ?', input.copies, it.id);
  if (machine && !it.machine_id) ctx.db.run('UPDATE print_order_items SET machine_id = ? WHERE id = ?', machine.id, it.id);
  ctx.audit(actor, input.kind === 'reprint' ? 'print.run.reprint' : 'print.run', 'print_order', o.id, {
    itemId: it.id,
    copies: input.copies,
    spoiledSheets: input.spoiledSheets,
    impressions,
    reason: input.reason ?? null,
  });
  return runId;
}

export function recordRun(ctx: AppContext, actor: Actor, orderId: string, input: z.infer<typeof PrintRunInput>) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (!['queued', 'printing', 'finishing', 'done'].includes(o.status)) throw conflict('BAD_STATUS', 'Đơn chưa sẵn sàng để in (cần chờ in hoặc đang in)');
    if (input.kind === 'print' && o.status === 'done') throw conflict('BAD_STATUS', 'Đơn đã xong, chỉ ghi được in lại');
    const it = ctx.db.get<Row>('SELECT * FROM print_order_items WHERE id = ? AND order_id = ?', input.itemId, orderId);
    if (!it) throw notFound('Dòng in');
    recordRunTx(ctx, actor, o, it, { machineId: input.machineId, kind: input.kind, copies: input.copies, spoiledSheets: input.spoiledSheets, reason: input.reason }, currentShift(ctx)?.id ?? null);
    if (o.status === 'queued') {
      ctx.db.run("UPDATE print_orders SET status = 'printing', updated_at = ? WHERE id = ?", ctx.now(), orderId);
      event(ctx, actor, orderId, 'queued', 'printing');
    }
    return getOrder(ctx, orderId);
  });
}

/** BR-14: chỉnh số trang / số bản phải có lý do; từ lúc chờ in trở đi cần quyền print.adjust (hoặc PIN quản lý). */
export function adjustItem(ctx: AppContext, actor: Actor, orderId: string, itemId: string, input: { pages: number; copies: number; reason: string }, approvalToken?: string | null) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (o.status === 'delivered' || o.status === 'cancelled' || o.status === 'done') throw conflict('ORDER_CLOSED', 'Đơn đã xong / giao / hủy, không chỉnh số lượng được');
    const it = ctx.db.get<Row>('SELECT * FROM print_order_items WHERE id = ? AND order_id = ?', itemId, orderId);
    if (!it) throw notFound('Dòng in');
    let approver: string | null = null;
    if (!['received', 'proofing'].includes(o.status)) approver = permOrApproval(ctx, actor, 'print.adjust', approvalToken, 'Đơn đã duyệt / đang in, chỉnh số lượng cần quản lý xác nhận');
    if (input.copies < it.printed_copies) throw conflict('BELOW_PRINTED', `Đã in ${it.printed_copies} bản, không giảm thấp hơn được`);
    if (input.pages !== it.pages && it.printed_copies > 0) throw conflict('ALREADY_PRINTED', 'Đã in một phần, không đổi số trang được');
    // BR-07: tính lại theo bậc đã chốt vào dòng khi tạo đơn; dòng cũ chưa có bản chốt thì dùng bậc hiện hành của bảng giá
    const tiersJson = (it.tiers_json as string | null) ?? (ctx.db.get<Row>('SELECT tiers_json FROM print_price_rules WHERE id = ?', it.rule_id)!.tiers_json as string);
    const c = calcPrintLine({ pages: input.pages, copies: input.copies, sides: it.sides as 1 | 2, tiers: JSON.parse(tiersJson) });
    ctx.db.run(
      'UPDATE print_order_items SET pages = ?, copies = ?, total_pages = ?, sheets = ?, unit_price_minor = ?, amount_minor = ? WHERE id = ?',
      input.pages,
      input.copies,
      c.totalPages,
      c.sheets,
      c.unitPriceMinor,
      c.amountMinor,
      itemId,
    );
    const printSub = ctx.db.get<Row>('SELECT COALESCE(SUM(amount_minor),0) AS s FROM print_order_items WHERE order_id = ?', orderId)!.s as number;
    const surcharge = o.rush ? rushSurcharge(printSub + o.finishing_subtotal_minor, getPrintSettings(ctx).rushSurchargeBp) : 0;
    const total = printSub + o.finishing_subtotal_minor + surcharge - o.discount_minor;
    if (total < 0) throw badRequest('Tổng đơn sau chỉnh nhỏ hơn giảm giá');
    ctx.db.run('UPDATE print_orders SET print_subtotal_minor = ?, rush_surcharge_minor = ?, total_minor = ?, updated_at = ? WHERE id = ?', printSub, surcharge, total, ctx.now(), orderId);
    ctx.audit(
      actor,
      'print.item.adjust',
      'print_order',
      orderId,
      { itemId, before: { pages: it.pages, copies: it.copies, amount: it.amount_minor }, after: { pages: input.pages, copies: input.copies, amount: c.amountMinor }, reason: input.reason, totalBefore: o.total_minor, totalAfter: total },
      approver,
    );
    event(ctx, actor, orderId, o.status, o.status, `Chỉnh số lượng: ${it.pages}x${it.copies} → ${input.pages}x${input.copies} (${input.reason})`);
    return getOrder(ctx, orderId);
  });
}

/** Thu cọc / thu tiền (trong ca đang mở). BR-16: không thu quá số còn phải trả. */
export function addPayment(ctx: AppContext, actor: Actor, orderId: string, input: z.infer<typeof PrintPaymentInput>, idempotencyKey: string) {
  if (!idempotencyKey || idempotencyKey.length < 8) throw badRequest('Thiếu Idempotency-Key');
  return ctx.db.tx(() => {
    const prev = idemGet(ctx, idempotencyKey, 'print_payment');
    if (prev) return getOrder(ctx, orderId);
    const shift = requireOpenShift(ctx);
    const o = orderRow(ctx, orderId);
    if (o.status === 'cancelled') throw conflict('ORDER_CLOSED', 'Đơn đã hủy');
    const balance = o.total_minor - o.paid_minor - o.debt_minor;
    if (input.amountMinor > balance) throw conflict('OVERPAY', 'Số tiền vượt số còn phải trả', { balanceMinor: balance });
    addPaymentRow(ctx, actor, orderId, shift.id, input.kind, input.method, input.amountMinor, input.note ?? null);
    ctx.audit(actor, input.kind === 'deposit' ? 'print.deposit' : 'print.payment', 'print_order', orderId, { amount: input.amountMinor, method: input.method });
    ctx.touchTxnTime(ctx.now());
    idemPut(ctx, idempotencyKey, 'print_payment', { orderId });
    return getOrder(ctx, orderId);
  });
}

/** BR-17: ghi nợ phần còn lại cho khách quen (trường học, văn phòng), kiểm hạn mức. */
export function chargeDebt(ctx: AppContext, actor: Actor, orderId: string, amountMinor: number, note: string | null | undefined, approvalToken?: string | null) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (o.status === 'cancelled') throw conflict('ORDER_CLOSED', 'Đơn đã hủy');
    const balance = o.total_minor - o.paid_minor - o.debt_minor;
    if (amountMinor > balance) throw conflict('OVERPAY', 'Số tiền vượt số còn phải trả', { balanceMinor: balance });
    const approver = checkCredit(ctx, actor, o.customer_id, amountMinor, approvalToken);
    addLedger(ctx, actor, o.customer_id, 'sale_debt', 'print_order', orderId, amountMinor, currentShift(ctx)?.id ?? null, note ?? `Nợ đơn in ${o.order_no}`);
    ctx.db.run('UPDATE print_orders SET debt_minor = debt_minor + ?, updated_at = ? WHERE id = ?', amountMinor, ctx.now(), orderId);
    ctx.audit(actor, 'print.debt', 'print_order', orderId, { amount: amountMinor }, approver);
    return getOrder(ctx, orderId);
  });
}

/** BR-18/19: giao từng phần (chỉ giao bản đã in); lần giao cuối cần đã thanh toán đủ (tiền hoặc ghi nợ). */
export function deliver(ctx: AppContext, actor: Actor, orderId: string, input: z.infer<typeof PrintDeliveryInput>) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (!['printing', 'finishing', 'done'].includes(o.status)) throw conflict('BAD_STATUS', 'Đơn chưa có bản in để giao');
    const items = new Map(ctx.db.all<Row>('SELECT * FROM print_order_items WHERE order_id = ?', orderId).map((i) => [i.id as string, i]));
    for (const x of input.items) {
      const it = items.get(x.itemId);
      if (!it) throw notFound('Dòng in');
      if (it.delivered_copies + x.copies > it.printed_copies) throw conflict('OVER_DELIVER', `Chỉ còn ${it.printed_copies - it.delivered_copies} bản đã in chưa giao`);
      it.delivered_copies += x.copies;
    }
    const all = [...items.values()].every((i) => i.delivered_copies >= i.copies);
    const balance = o.total_minor - o.paid_minor - o.debt_minor;
    if (all && balance > 0) throw conflict('PAYMENT_REQUIRED', 'Lần giao cuối: cần thu đủ tiền hoặc ghi nợ phần còn lại', { balanceMinor: balance });
    if (all && o.status !== 'done') {
      const left = [...items.values()].some((i) => i.printed_copies < i.copies);
      if (left) throw conflict('NOT_FULLY_PRINTED', 'Còn dòng chưa in đủ số bản');
    }
    const did = uuidv7();
    const now = ctx.now();
    ctx.db.run('INSERT INTO print_deliveries(id, order_id, receiver_name, note, created_by, created_at) VALUES (?,?,?,?,?,?)', did, orderId, input.receiverName ?? null, input.note ?? null, actor.userId, now);
    for (const x of input.items) {
      ctx.db.run('INSERT INTO print_delivery_items(delivery_id, item_id, copies) VALUES (?,?,?)', did, x.itemId, x.copies);
      ctx.db.run('UPDATE print_order_items SET delivered_copies = delivered_copies + ? WHERE id = ?', x.copies, x.itemId);
    }
    if (all) {
      const days = getPrintSettings(ctx).fileRetentionDays;
      ctx.db.run(
        "UPDATE print_orders SET status = 'delivered', delivered_at = ?, completed_at = COALESCE(completed_at, ?), file_purge_due_at = CASE WHEN file_ref IS NOT NULL AND file_purged_at IS NULL THEN ? END, updated_at = ? WHERE id = ?",
        now,
        now,
        now + days * 86_400_000,
        now,
        orderId,
      );
      event(ctx, actor, orderId, o.status, 'delivered', input.receiverName ? `Người nhận: ${input.receiverName}` : null);
    }
    ctx.audit(actor, 'print.deliver', 'print_order', orderId, { deliveryId: did, items: input.items, final: all });
    return getOrder(ctx, orderId);
  });
}

/**
 * BR-20: hủy đơn phải có lý do; đơn đã vào in / đã giao cần quyền print.adjust (hoặc PIN).
 * Giấy đã in không hoàn kho. Tiền đã thu được hoàn bằng phiếu hoàn liên kết trong ca đang mở, nợ được ghi giảm.
 */
export function cancelOrder(ctx: AppContext, actor: Actor, orderId: string, reason: string, approvalToken?: string | null) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (o.status === 'cancelled') throw conflict('ORDER_CLOSED', 'Đơn đã hủy');
    let approver: string | null = null;
    if (!['received', 'proofing', 'queued'].includes(o.status)) approver = permOrApproval(ctx, actor, 'print.adjust', approvalToken, 'Đơn đã in / đã giao, hủy cần quản lý xác nhận');
    if (o.paid_minor > 0) {
      const shift = requireOpenShift(ctx);
      const byMethod = ctx.db.all<Row>('SELECT method, SUM(amount_minor) AS amt FROM print_payments WHERE order_id = ? GROUP BY method HAVING SUM(amount_minor) > 0', orderId);
      for (const m of byMethod) addPaymentRow(ctx, actor, orderId, shift.id, 'refund', m.method, -(m.amt as number), `Hoàn tiền hủy đơn ${o.order_no}`);
    }
    if (o.debt_minor > 0) {
      addLedger(ctx, actor, o.customer_id, 'void_reversal', 'print_order', orderId, -o.debt_minor, currentShift(ctx)?.id ?? null, `Hủy đơn in ${o.order_no}`);
      ctx.db.run('UPDATE print_orders SET debt_minor = 0 WHERE id = ?', orderId);
    }
    const now = ctx.now();
    const days = getPrintSettings(ctx).fileRetentionDays;
    ctx.db.run(
      "UPDATE print_orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, file_purge_due_at = CASE WHEN file_ref IS NOT NULL AND file_purged_at IS NULL THEN ? END, updated_at = ? WHERE id = ?",
      now,
      actor.userId,
      reason,
      now + days * 86_400_000,
      now,
      orderId,
    );
    event(ctx, actor, orderId, o.status, 'cancelled', reason);
    ctx.audit(actor, 'print.order.cancel', 'print_order', orderId, { reason, from: o.status, refunded: o.paid_minor, debtReversed: o.debt_minor }, approver);
    return getOrder(ctx, orderId);
  });
}

/** BR-21: danh sách file khách đã quá hạn lưu (sau giao / hủy + số ngày cài đặt), cần xóa. */
export function filesDue(ctx: AppContext) {
  return ctx.db
    .all<Row>(
      `SELECT o.id, o.order_no, o.file_ref, o.file_purge_due_at, o.status, c.name AS customer_name, o.contact_name
       FROM print_orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.store_id = ? AND o.file_ref IS NOT NULL AND o.file_purged_at IS NULL AND o.file_purge_due_at IS NOT NULL AND o.file_purge_due_at <= ?
       ORDER BY o.file_purge_due_at`,
      ctx.storeId(),
      ctx.now(),
    )
    .map((r) => ({ id: r.id as string, orderNo: r.order_no as string, fileRef: r.file_ref as string, dueAt: r.file_purge_due_at as number, status: r.status as string, customerName: (r.customer_name ?? r.contact_name) as string | null }));
}

export function markFilePurged(ctx: AppContext, actor: Actor, orderId: string) {
  return ctx.db.tx(() => {
    const o = orderRow(ctx, orderId);
    if (!o.file_ref) throw conflict('NO_FILE', 'Đơn không ghi nhận file');
    if (o.file_purged_at) return getOrder(ctx, orderId);
    ctx.db.run('UPDATE print_orders SET file_purged_at = ?, updated_at = ? WHERE id = ?', ctx.now(), ctx.now(), orderId);
    ctx.audit(actor, 'print.file.purged', 'print_order', orderId, { fileRef: o.file_ref });
    return getOrder(ctx, orderId);
  });
}

// ---------------------------------------------------------------- số đếm máy theo ca

/** BR-22: nhập số đếm đầu / cuối ca cho từng máy (ca đang mở). Sửa lại phải ghi lý do; không nhỏ hơn số đầu ca. */
export function recordCounter(ctx: AppContext, actor: Actor, input: z.infer<typeof CounterReadingInput>) {
  return ctx.db.tx(() => {
    const shift = requireOpenShift(ctx);
    machineRow(ctx, input.machineId);
    const cur = ctx.db.get<Row>('SELECT * FROM machine_counters WHERE shift_id = ? AND machine_id = ? AND kind = ?', shift.id, input.machineId, input.kind);
    if (input.kind === 'close') {
      const open = openingReading(ctx, shift.id, input.machineId);
      if (open !== null && input.reading < open) throw badRequest('Số đếm cuối ca nhỏ hơn số đầu ca');
    }
    if (cur) {
      if (!input.note?.trim()) throw badRequest('Sửa số đếm đã nhập phải ghi lý do');
      ctx.db.run('UPDATE machine_counters SET reading = ?, note = ?, created_by = ?, created_at = ? WHERE id = ?', input.reading, input.note, actor.userId, ctx.now(), cur.id);
      ctx.audit(actor, 'print.counter.update', 'machine_counter', cur.id, { before: cur.reading, after: input.reading, note: input.note });
    } else {
      const id = uuidv7();
      ctx.db.run(
        'INSERT INTO machine_counters(id, store_id, machine_id, shift_id, kind, reading, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        id,
        ctx.storeId(),
        input.machineId,
        shift.id,
        input.kind,
        input.reading,
        input.note ?? null,
        actor.userId,
        ctx.now(),
      );
      ctx.audit(actor, 'print.counter', 'machine_counter', id, { machineId: input.machineId, kind: input.kind, reading: input.reading });
    }
    return counterReconciliation(ctx, shift.id);
  });
}

/** Số đầu ca: số nhập đầu ca; không có thì lấy số cuối ca gần nhất trước đó của máy. */
function openingReading(ctx: AppContext, shiftId: string, machineId: string): number | null {
  const r = ctx.db.get<Row>("SELECT reading FROM machine_counters WHERE shift_id = ? AND machine_id = ? AND kind = 'open'", shiftId, machineId);
  if (r) return r.reading as number;
  const s = ctx.db.get<Row>('SELECT opened_at FROM shifts WHERE id = ?', shiftId);
  if (!s) return null;
  const prev = ctx.db.get<Row>(
    "SELECT mc.reading FROM machine_counters mc JOIN shifts sh ON sh.id = mc.shift_id WHERE mc.machine_id = ? AND mc.kind = 'close' AND sh.opened_at <= ? AND sh.id <> ? ORDER BY sh.opened_at DESC, mc.created_at DESC LIMIT 1",
    machineId,
    s.opened_at,
    shiftId,
  );
  return prev ? (prev.reading as number) : null;
}

/** BR-23: đối chiếu số đếm máy với số mặt in đã ghi trên đơn trong ca; lệch vượt ngưỡng thì cảnh báo (in không ghi đơn = thất thu). */
export function counterReconciliation(ctx: AppContext, shiftId: string) {
  const tol = getPrintSettings(ctx).counterToleranceImpressions;
  return listMachines(ctx).map((m) => {
    const open = openingReading(ctx, shiftId, m.id);
    const closeRow = ctx.db.get<Row>("SELECT reading FROM machine_counters WHERE shift_id = ? AND machine_id = ? AND kind = 'close'", shiftId, m.id);
    const close = closeRow ? (closeRow.reading as number) : null;
    const rec = ctx.db.get<Row>('SELECT COALESCE(SUM(impressions),0) AS imp, COUNT(*) AS n FROM print_runs WHERE shift_id = ? AND machine_id = ?', shiftId, m.id)!;
    const counted = open !== null && close !== null ? close - open : null;
    const gap = counted !== null ? counted - (rec.imp as number) : null;
    return {
      machineId: m.id,
      machineCode: m.code,
      machineName: m.name,
      active: m.active,
      openReading: open,
      closeReading: close,
      counted,
      recordedImpressions: rec.imp as number,
      runs: rec.n as number,
      gap,
      warning: gap !== null && Math.abs(gap) > tol,
    };
  }).filter((r) => r.active || r.openReading !== null || r.closeReading !== null || r.runs > 0);
}

// ---------------------------------------------------------------- ca + báo cáo

/** Tiền đơn in theo phương thức trong ca (đã trừ hoàn) + nợ ghi trong ca, để cộng vào đối soát cuối ca. */
export function shiftPrintTotals(ctx: AppContext, shiftId: string) {
  const rows = ctx.db.all<Row>('SELECT method, SUM(amount_minor) AS amt FROM print_payments WHERE shift_id = ? GROUP BY method', shiftId);
  const by = (m: string) => (rows.find((r) => r.method === m)?.amt as number | undefined) ?? 0;
  const debt = ctx.db.get<Row>("SELECT COALESCE(SUM(amount_minor),0) AS s FROM customer_ledger_entries WHERE shift_id = ? AND source_type = 'print_order'", shiftId)!.s as number;
  const n = ctx.db.get<Row>('SELECT COUNT(DISTINCT order_id) AS n FROM print_payments WHERE shift_id = ?', shiftId)!.n as number;
  return { cashMinor: by('cash'), transferMinor: by('bank_transfer'), cardMinor: by('card'), debtMinor: debt, orderCount: n };
}

export function printReport(ctx: AppContext, from: number, to: number) {
  const orders = ctx.db.get<Row>(
    `SELECT COUNT(*) FILTER (WHERE status <> 'cancelled') AS n, COUNT(*) FILTER (WHERE status = 'cancelled') AS n_cancel,
        COALESCE(SUM(total_minor) FILTER (WHERE status <> 'cancelled'), 0) AS revenue,
        COALESCE(SUM(discount_minor) FILTER (WHERE status <> 'cancelled'), 0) AS discount,
        COUNT(*) FILTER (WHERE kind = 'walkin' AND status <> 'cancelled') AS n_walkin,
        COUNT(*) FILTER (WHERE rush = 1 AND status <> 'cancelled') AS n_rush
     FROM print_orders WHERE store_id = ? AND created_at >= ? AND created_at < ?`,
    ctx.storeId(),
    from,
    to,
  )!;
  const machines = ctx.db
    .all<Row>(
      `SELECT m.code, m.name, COUNT(r.id) AS runs, COALESCE(SUM(r.impressions),0) AS impressions, COALESCE(SUM(r.good_sheets),0) AS good,
          COALESCE(SUM(r.spoiled_sheets),0) AS spoiled, COALESCE(SUM(r.ink_cost_minor),0) AS ink,
          COALESCE(SUM(r.copies) FILTER (WHERE r.kind = 'reprint'),0) AS reprints
       FROM print_machines m LEFT JOIN print_runs r ON r.machine_id = m.id AND r.created_at >= ? AND r.created_at < ?
       WHERE m.store_id = ? GROUP BY m.id ORDER BY m.code`,
      from,
      to,
      ctx.storeId(),
    )
    .map((r) => ({ code: r.code as string, name: r.name as string, runs: r.runs as number, impressions: r.impressions as number, goodSheets: r.good as number, spoiledSheets: r.spoiled as number, reprintCopies: r.reprints as number, inkCostMinor: r.ink as number }));
  const paper = ctx.db
    .all<Row>(
      `SELECT i.paper_name, SUM(r.good_sheets) AS good, SUM(r.spoiled_sheets) AS spoiled, SUM(r.paper_cost_minor) AS cost,
          SUM(r.good_sheets) FILTER (WHERE r.kind = 'reprint') AS reprint_sheets
       FROM print_runs r JOIN print_order_items i ON i.id = r.item_id
       WHERE r.store_id = ? AND r.created_at >= ? AND r.created_at < ? GROUP BY i.paper_name ORDER BY i.paper_name`,
      ctx.storeId(),
      from,
      to,
    )
    .map((r) => ({ paperName: r.paper_name as string, goodSheets: r.good as number, spoiledSheets: r.spoiled as number, reprintSheets: (r.reprint_sheets as number | null) ?? 0, costMinor: r.cost as number }));
  const profit = ctx.db
    .all<Row>(
      `SELECT o.id, o.order_no, o.kind, o.status, o.total_minor, COALESCE(c.name, o.contact_name) AS customer_name,
          (SELECT COALESCE(SUM(paper_cost_minor + ink_cost_minor),0) FROM print_runs WHERE order_id = o.id) AS run_cost,
          (SELECT COALESCE(SUM(unit_cost_minor * qty),0) FROM print_order_finishings WHERE order_id = o.id) AS fin_cost
       FROM print_orders o LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.store_id = ? AND o.created_at >= ? AND o.created_at < ? AND o.status <> 'cancelled'
       ORDER BY o.created_at DESC LIMIT 500`,
      ctx.storeId(),
      from,
      to,
    )
    .map((r) => {
      const cost = (r.run_cost as number) + (r.fin_cost as number);
      return { id: r.id as string, orderNo: r.order_no as string, kind: r.kind as string, status: r.status as string, customerName: r.customer_name as string | null, totalMinor: r.total_minor as number, costMinor: cost, profitMinor: (r.total_minor as number) - cost };
    });
  const costTotal = profit.reduce((a, p) => a + p.costMinor, 0);
  return {
    summary: {
      orderCount: orders.n as number,
      cancelledCount: orders.n_cancel as number,
      walkinCount: orders.n_walkin as number,
      rushCount: orders.n_rush as number,
      revenueMinor: orders.revenue as number,
      discountMinor: orders.discount as number,
      costMinor: costTotal,
      profitMinor: (orders.revenue as number) - costTotal,
    },
    machines,
    paper,
    profit,
  };
}

export function printDashboard(ctx: AppContext, withMoney = true) {
  const now = ctx.now();
  const r = ctx.db.get<Row>(
    `SELECT COUNT(*) FILTER (WHERE status NOT IN ('delivered','cancelled')) AS active,
       COUNT(*) FILTER (WHERE status = 'proofing') AS proofing,
       COUNT(*) FILTER (WHERE status IN ('queued','printing','finishing')) AS production,
       COUNT(*) FILTER (WHERE status = 'done') AS ready,
       COUNT(*) FILTER (WHERE rush = 1 AND status NOT IN ('done','delivered','cancelled')) AS rush,
       COUNT(*) FILTER (WHERE due_at IS NOT NULL AND due_at < ? AND status NOT IN ('done','delivered','cancelled')) AS overdue
     FROM print_orders WHERE store_id = ?`,
    now,
    ctx.storeId(),
  )!;
  const lowPaper = listRules(ctx, true)
    .filter((x) => x.paperStockSheets !== null && x.paperStockSheets < 500)
    .map((x) => ({ paperName: x.paperProductName ?? x.paperName, sheets: x.paperStockSheets! }));
  const uniq = [...new Map(lowPaper.map((x) => [x.paperName, x])).values()];
  // Doanh thu in ghi nhận khi giao (đơn lấy ngay giao ngay); tiền thu theo phiếu thu trong ngày.
  const tz = ctx.tz();
  const dayFrom = startOfBusinessDay(now, tz);
  const from7 = startOfBusinessDay(dayFrom - 6 * 86_400_000 + 3_600_000, tz);
  const delivered = ctx.db.all<Row>(
    "SELECT delivered_at, total_minor FROM print_orders WHERE store_id = ? AND status = 'delivered' AND delivered_at >= ? AND delivered_at <= ?",
    ctx.storeId(),
    from7,
    now,
  );
  const byDay = new Map<string, { orders: number; netMinor: number }>();
  for (const x of delivered) {
    const k = businessDate(x.delivered_at as number, tz);
    const v = byDay.get(k) ?? { orders: 0, netMinor: 0 };
    v.orders++;
    v.netMinor += x.total_minor as number;
    byDay.set(k, v);
  }
  const todayKey = businessDate(now, tz);
  const last7 = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, label: `${k.slice(6, 8)}/${k.slice(4, 6)}/${k.slice(0, 4)}`, ...v }));
  const pays = ctx.db.all<Row>(
    'SELECT method, SUM(amount_minor) AS s FROM print_payments WHERE store_id = ? AND created_at >= ? AND created_at <= ? GROUP BY method',
    ctx.storeId(),
    dayFrom,
    now,
  );
  const paymentsToday: Record<string, number> = {};
  for (const x of pays) paymentsToday[x.method as string] = x.s as number;
  return {
    today: withMoney ? { revenueMinor: byDay.get(todayKey)?.netMinor ?? 0, deliveredOrders: byDay.get(todayKey)?.orders ?? 0, paymentsByMethod: paymentsToday } : null,
    last7: withMoney ? last7 : [],
    activeOrders: r.active as number,
    proofing: r.proofing as number,
    inProduction: r.production as number,
    readyToDeliver: r.ready as number,
    rush: r.rush as number,
    overdue: r.overdue as number,
    filesDue: filesDue(ctx).length,
    lowPaper: uniq,
  };
}
