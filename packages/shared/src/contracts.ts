// SPDX-License-Identifier: GPL-3.0-or-later
// Zod schemas cho input API (dùng chung server validate + web form) và kiểu DTO trả về.
import { z } from 'zod';
import type { Permission, RoleCode, DiscountLimits } from './permissions.ts';

const id = z.string().min(1).max(64);
const money = z.number().int().min(0).max(1e13);
const qty = z.number().int().positive().max(1e12);
const text = (max = 255) => z.string().trim().max(max);
const optText = (max = 255) => z.string().trim().max(max).optional().nullable();

// ---------------- Auth / setup
export const SetupInput = z.object({
  storeName: text(120).min(1),
  storePhone: optText(30),
  storeAddress: optText(255),
  adminUsername: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  adminFullName: text(80).min(1),
  adminPassword: z.string().min(8).max(128),
  adminPin: z.string().regex(/^\d{4,6}$/),
  sampleData: z.boolean().default(false),
  /** Chỉ chế độ máy chủ: mã khởi tạo in ra trong nhật ký máy chủ lần chạy đầu. */
  setupToken: z.string().trim().max(64).optional(),
});
export type SetupInput = z.infer<typeof SetupInput>;

export const LoginInput = z.object({ username: z.string().trim().min(1).max(40), password: z.string().min(1).max(128) });
export const ApproveInput = z.object({ username: z.string().trim().min(1).max(40), pin: z.string().regex(/^\d{4,6}$/), permission: z.string().max(60) });
export const ChangePasswordInput = z.object({ oldPassword: z.string().min(1), newPassword: z.string().min(8).max(128) });

export const UserInput = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.]+$/),
  fullName: text(80).min(1),
  role: z.enum(['admin', 'manager', 'cashier', 'operator']),
  password: z.string().min(8).max(128).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional().nullable(),
  active: z.boolean().default(true),
});

// ---------------- Catalog
export const CategoryInput = z.object({ name: text(80).min(1), active: z.boolean().default(true) });
export const UnitInput = z.object({ name: text(30).min(1), allowDecimal: z.boolean().default(false), active: z.boolean().default(true) });

export const ProductUnitInput = z.object({
  id: id.optional(),
  unitId: id,
  factor: z.number().int().min(1).max(100000),
  isBase: z.boolean(),
  retailPriceMinor: money,
  wholesalePriceMinor: money.nullable().optional(),
  barcodes: z.array(z.string().trim().min(1).max(64)).max(10).default([]),
  active: z.boolean().default(true),
});
export const ProductInput = z.object({
  sku: z.string().trim().max(40).optional().nullable(), // trống -> tự sinh
  name: text(200).min(1),
  categoryId: id.nullable().optional(),
  trackInventory: z.boolean().default(true),
  active: z.boolean().default(true),
  units: z.array(ProductUnitInput).min(1).max(10),
});
export type ProductInput = z.infer<typeof ProductInput>;

// ---------------- Partners
export const CustomerInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  groupId: id.nullable().optional(),
  creditLimitMinor: money.nullable().optional(),
  address: optText(255),
  taxCode: optText(20),
  note: optText(500),
  openingDebtMinor: z.number().int().min(0).max(1e13).optional(),
  active: z.boolean().default(true),
});
export const SupplierInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  address: optText(255),
  note: optText(500),
  active: z.boolean().default(true),
});

// ---------------- Inventory
export const ReceiptItemInput = z.object({ productUnitId: id, qtyMilli: qty, unitCostMinor: money });
export const ReceiptInput = z.object({
  supplierId: id.nullable().optional(),
  receivedAt: z.number().int().optional(),
  note: optText(500),
  items: z.array(ReceiptItemInput).max(1000),
});
export const CountCreateInput = z.object({ categoryId: id.nullable().optional(), note: optText(500) });
export const CountItemsInput = z.object({
  items: z.array(z.object({ variantId: id, countedQtyMilli: z.number().int().min(0).max(1e12).nullable() })).max(5000),
});
export const AdjustmentInput = z.object({
  reason: z.enum(['damaged', 'lost', 'internal_use', 'other']),
  note: optText(500),
  items: z.array(z.object({ variantId: id, qtyDeltaMilli: z.number().int().refine((v) => v !== 0) })).min(1).max(1000),
});

// ---------------- Shifts
export const ShiftOpenInput = z.object({ openingCashMinor: money });
export const ShiftCloseInput = z.object({ countedCashMinor: money, note: optText(500) });

// ---------------- Sales
export const DraftCreateInput = z.object({ clientRef: z.string().max(64).optional() });
export const DraftPatchInput = z.object({
  customerId: id.nullable().optional(),
  note: optText(500),
  orderDiscountMinor: money.optional(),
  label: optText(40),
});
export const DraftAddItemInput = z
  .object({ productUnitId: id.optional(), barcode: z.string().trim().max(64).optional(), qtyMilli: qty.default(1000) })
  .refine((v) => v.productUnitId || v.barcode, 'Cần productUnitId hoặc barcode');
export const DraftItemPatchInput = z.object({
  qtyMilli: qty.optional(),
  unitPriceMinor: money.optional(),
  discountMinor: money.optional(),
});
export const PaymentMethod = z.enum(['cash', 'bank_transfer', 'card']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;
export const CheckoutInput = z.object({
  expectedVersion: z.number().int().min(0),
  payments: z
    .array(
      z.object({
        method: PaymentMethod,
        amountMinor: money,
        tenderedMinor: money.optional(),
        reference: optText(60),
      }),
    )
    .max(5),
  debtMinor: money.default(0),
  confirmClock: z.boolean().optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;
export const VoidInput = z.object({ reason: text(255).min(3) });
export const DebtPaymentInput = z.object({ amountMinor: money.refine((v) => v > 0), method: z.enum(['cash', 'bank_transfer']), note: optText(500) });

// ---------------- Settings
export const StoreSettingsInput = z.object({
  name: text(120).min(1),
  phone: optText(30),
  address: optText(255),
  taxCode: optText(20),
  receiptFooter: optText(300),
  paperWidth: z.enum(['58', '80']),
  kioskPrinting: z.boolean(),
  allowNegativeStock: z.boolean(),
  bankBin: z.string().regex(/^\d{6}$/).nullable().optional(),
  bankAccountNo: z.string().regex(/^[0-9A-Za-z]{1,19}$/).nullable().optional(),
  bankAccountName: optText(80),
  showQrOnReceipt: z.boolean(),
  backupExternalDir: optText(400),
  backupPasswordEnabled: z.boolean().optional(),
  backupOrdersExcel: z.boolean().optional(),
  updateCheckEnabled: z.boolean(),
  sessionIdleHours: z.number().int().min(1).max(72),
});
export type StoreSettingsInput = z.infer<typeof StoreSettingsInput>;

// ---------------- DTOs
export interface MeDto {
  user: { id: string; username: string; fullName: string; role: RoleCode };
  permissions: Permission[];
  csrfToken: string;
  store: { id: string; name: string; timezone: string };
}

export interface DiscountLimitsDto {
  limits: DiscountLimits;
}

export interface ProductUnitDto {
  id: string;
  variantId: string;
  unitId: string;
  unitName: string;
  allowDecimal: boolean;
  factor: number;
  isBase: boolean;
  retailPriceMinor: number;
  wholesalePriceMinor: number | null;
  barcodes: string[];
  active: boolean;
}
export interface ProductDto {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  trackInventory: boolean;
  active: boolean;
  variantId: string;
  baseUnitName: string;
  avgCostMinor: number;
  qtyOnHandMilli: number;
  units: ProductUnitDto[];
}

export interface DraftItemDto {
  id: string;
  productUnitId: string;
  variantId: string;
  productName: string;
  sku: string;
  unitName: string;
  allowDecimal: boolean;
  factor: number;
  qtyMilli: number;
  listPriceMinor: number;
  currentListPriceMinor: number;
  unitPriceMinor: number;
  priceSource: 'list' | 'manual';
  discountMinor: number;
  grossMinor: number;
  lineTotalMinor: number;
  qtyOnHandMilli: number;
}
export interface DraftDto {
  id: string;
  label: string | null;
  status: string;
  version: number;
  customer: { id: string; name: string; phone: string | null; priceLevel: 'retail' | 'wholesale'; debtBalanceMinor: number; creditLimitMinor: number | null } | null;
  note: string | null;
  orderDiscountMinor: number;
  items: DraftItemDto[];
  totals: { grossMinor: number; discountMinor: number; totalMinor: number };
  transferRef: string;
  createdAt: number;
  updatedAt: number;
}

export interface CheckoutResultDto {
  saleId: string;
  invoiceNo: string;
  totalMinor: number;
  paidMinor: number;
  debtMinor: number;
  changeMinor: number;
  customerDebtBalanceMinor: number | null;
}

export interface ApiErrorDto {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}
