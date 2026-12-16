// SPDX-License-Identifier: GPL-3.0-or-later
// Ghi sổ kho: mọi thay đổi tồn đi qua postMovement() trong transaction của chứng từ.
import { movingAverage, valueOf } from '@printing/shared';
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { uuidv7 } from '../core/ids.ts';

export type MovementType = 'receipt' | 'sale' | 'sale_void' | 'count_adjust' | 'adjust' | 'print_use' | 'print_waste';

export function defaultWarehouseId(ctx: AppContext): string {
  return ctx.db.get<Row>('SELECT id FROM warehouses WHERE store_id = ? AND is_default = 1', ctx.storeId())!.id;
}

export function getBalance(ctx: AppContext, warehouseId: string, variantId: string): { qty: number; avg: number } {
  const b = ctx.db.get<Row>('SELECT qty_on_hand_milli, avg_cost_minor FROM stock_balances WHERE warehouse_id = ? AND variant_id = ?', warehouseId, variantId);
  return b ? { qty: b.qty_on_hand_milli, avg: b.avg_cost_minor } : { qty: 0, avg: 0 };
}

export interface MovementInput {
  warehouseId: string;
  variantId: string;
  type: MovementType;
  sourceType: string;
  sourceId: string;
  qtyDeltaMilli: number;
  /** Tổng giá trị hàng nhập (chỉ dùng khi qtyDelta > 0). Mặc định = delta x giá vốn hiện tại. */
  inValueMinor?: number;
}

export interface MovementResult {
  unitCostMinor: number; // giá vốn/1 đơn vị cơ sở áp dụng cho movement
  balanceAfterMilli: number;
}

export function postMovement(ctx: AppContext, m: MovementInput): MovementResult {
  if (!ctx.db.inTransaction) throw new Error('postMovement phải chạy trong transaction');
  const now = ctx.now();
  const cur = getBalance(ctx, m.warehouseId, m.variantId);
  let newAvg = cur.avg;
  let unitCost = cur.avg;
  if (m.qtyDeltaMilli > 0) {
    const inValue = m.inValueMinor ?? valueOf(m.qtyDeltaMilli, cur.avg);
    newAvg = movingAverage(cur.qty, cur.avg, m.qtyDeltaMilli, inValue);
    unitCost = m.inValueMinor !== undefined ? Math.round((inValue * 1000) / m.qtyDeltaMilli) : cur.avg;
  }
  const newQty = cur.qty + m.qtyDeltaMilli;
  ctx.db.run(
    `INSERT INTO stock_balances(store_id, warehouse_id, variant_id, qty_on_hand_milli, avg_cost_minor, last_movement_at, updated_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(warehouse_id, variant_id) DO UPDATE SET qty_on_hand_milli = excluded.qty_on_hand_milli,
       avg_cost_minor = excluded.avg_cost_minor, last_movement_at = excluded.last_movement_at, updated_at = excluded.updated_at`,
    ctx.storeId(),
    m.warehouseId,
    m.variantId,
    newQty,
    newAvg,
    now,
    now,
  );
  ctx.db.run('UPDATE product_variants SET avg_cost_minor = ? WHERE id = ?', newAvg, m.variantId);
  ctx.db.run(
    `INSERT INTO stock_movements(id, store_id, warehouse_id, variant_id, movement_type, source_type, source_id, qty_delta_milli, unit_cost_minor, balance_after_milli, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    uuidv7(),
    ctx.storeId(),
    m.warehouseId,
    m.variantId,
    m.type,
    m.sourceType,
    m.sourceId,
    m.qtyDeltaMilli,
    unitCost,
    newQty,
    now,
  );
  return { unitCostMinor: unitCost, balanceAfterMilli: newQty };
}

export function allowNegativeStock(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('allowNegativeStock', false);
}
