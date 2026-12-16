// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ tiệm in / photocopy: tính giá theo khổ, màu, số mặt, bậc số lượng trang; gia công; trạng thái đơn in.
// Hàm thuần, dùng chung cho máy chủ (tính thật) và giao diện (tính nhanh tại quầy).
import { z } from 'zod';

export const PAPER_SIZES = ['A5', 'A4', 'A3', 'LARGE'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];
export const PAPER_SIZE_LABELS: Record<PaperSize, string> = { A5: 'A5', A4: 'A4', A3: 'A3', LARGE: 'Khổ lớn' };

export const COLOR_MODES = ['bw', 'color'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];
export const COLOR_LABELS: Record<ColorMode, string> = { bw: 'Đen trắng', color: 'Màu' };

export const FINISHING_MODES = ['per_copy', 'per_sheet', 'per_job'] as const;
export type FinishingMode = (typeof FINISHING_MODES)[number];
export const FINISHING_MODE_LABELS: Record<FinishingMode, string> = { per_copy: 'Theo cuốn / bản', per_sheet: 'Theo tờ', per_job: 'Theo đơn' };

/** Trạng thái đơn in theo hẹn (đơn lấy ngay tạo xong là delivered). */
export const PRINT_STATUSES = ['received', 'proofing', 'queued', 'printing', 'finishing', 'done', 'delivered', 'cancelled'] as const;
export type PrintStatus = (typeof PRINT_STATUSES)[number];
export const PRINT_STATUS_LABELS: Record<PrintStatus, string> = {
  received: 'Đã nhận file',
  proofing: 'Chờ duyệt mẫu',
  queued: 'Chờ in',
  printing: 'Đang in',
  finishing: 'Gia công',
  done: 'Xong',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
};

/** BR-08: chuyển trạng thái hợp lệ (không tính hủy và giao, có hàm riêng). */
export const PRINT_TRANSITIONS: Record<PrintStatus, PrintStatus[]> = {
  received: ['proofing', 'queued'],
  proofing: ['queued'],
  queued: ['printing'],
  printing: ['finishing', 'done'],
  finishing: ['done'],
  done: [],
  delivered: [],
  cancelled: [],
};

export interface PriceTier {
  /** Áp dụng khi tổng số trang của dòng (trang x bản) >= minPages. */
  minPages: number;
  /** Giá một trang (một mặt in), đồng. */
  unitPriceMinor: number;
}

/** BR-02: chọn bậc giá có minPages lớn nhất mà không vượt tổng số trang; ít hơn bậc đầu thì dùng bậc đầu. */
export function pickTier(tiers: PriceTier[], totalPages: number): PriceTier {
  if (!tiers.length) throw new Error('Bảng giá chưa có bậc giá');
  const sorted = [...tiers].sort((a, b) => a.minPages - b.minPages);
  let tier = sorted[0]!;
  for (const x of sorted) if (x.minPages <= totalPages) tier = x;
  return tier;
}

/** BR-03: số tờ giấy cho một bản = ceil(trang / số mặt); in hai mặt thì trang lẻ vẫn tốn nguyên tờ. */
export function sheetsPerCopy(pages: number, sides: 1 | 2): number {
  return Math.ceil(pages / sides);
}

export interface PrintLineCalc {
  totalPages: number;
  sheets: number;
  unitPriceMinor: number;
  amountMinor: number;
}

/** BR-01/02/03: tiền một dòng in = giá bậc x tổng số trang; số tờ dùng để trừ tồn giấy. */
export function calcPrintLine(input: { pages: number; copies: number; sides: 1 | 2; tiers: PriceTier[] }): PrintLineCalc {
  const totalPages = input.pages * input.copies;
  const tier = pickTier(input.tiers, totalPages);
  return {
    totalPages,
    sheets: sheetsPerCopy(input.pages, input.sides) * input.copies,
    unitPriceMinor: tier.unitPriceMinor,
    amountMinor: tier.unitPriceMinor * totalPages,
  };
}

/** BR-04: số lượng gia công mặc định theo cách tính. */
export function finishingDefaultQty(mode: FinishingMode, copies: number, sheets: number): number {
  return mode === 'per_copy' ? copies : mode === 'per_sheet' ? sheets : 1;
}

/** BR-05: phụ thu đơn gấp theo phần vạn (bp), làm tròn đồng. */
export function rushSurcharge(subtotalMinor: number, bp: number): number {
  return Math.round((subtotalMinor * bp) / 10000);
}

/** BR-12: số mặt in (để đối chiếu số đếm máy) = trang của các bản đạt + tờ hỏng x số mặt. */
export function impressionsOf(pages: number, copies: number, spoiledSheets: number, sides: 1 | 2): number {
  return pages * copies + spoiledSheets * sides;
}

// ---------- schema API

export const TierSchema = z.object({ minPages: z.number().int().min(1).max(10_000_000), unitPriceMinor: z.number().int().min(0).max(100_000_000) });

export const PriceRuleInput = z.object({
  name: z.string().trim().min(1).max(120),
  paperSize: z.enum(PAPER_SIZES),
  colorMode: z.enum(COLOR_MODES),
  sides: z.union([z.literal(1), z.literal(2)]),
  paperName: z.string().trim().min(1).max(80),
  /** Sản phẩm giấy (đơn vị cơ sở = tờ) để trừ tồn; null = không theo dõi tồn. */
  paperProductId: z.string().nullable().optional(),
  tiers: z.array(TierSchema).min(1).max(20),
  active: z.boolean().default(true),
});
export type PriceRuleInput = z.infer<typeof PriceRuleInput>;

export const FinishingInput = z.object({
  name: z.string().trim().min(1).max(80),
  mode: z.enum(FINISHING_MODES),
  unitPriceMinor: z.number().int().min(0).max(100_000_000),
  unitCostMinor: z.number().int().min(0).max(100_000_000).default(0),
  active: z.boolean().default(true),
});
export type FinishingInput = z.infer<typeof FinishingInput>;

export const MachineInput = z.object({
  name: z.string().trim().min(1).max(80),
  colorCapable: z.boolean().default(false),
  /** Chi phí mực / bản quyền in cho một mặt in, đồng. */
  inkCostBwMinor: z.number().int().min(0).max(1_000_000).default(0),
  inkCostColorMinor: z.number().int().min(0).max(1_000_000).default(0),
  active: z.boolean().default(true),
});
export type MachineInput = z.infer<typeof MachineInput>;

export const PrintItemInput = z.object({
  ruleId: z.string().min(1),
  description: z.string().trim().max(200).nullable().optional(),
  pages: z.number().int().min(1).max(100_000),
  copies: z.number().int().min(1).max(100_000),
  machineId: z.string().nullable().optional(),
  /** Đơn lấy ngay: số tờ hỏng ghi luôn khi in. */
  spoiledSheets: z.number().int().min(0).max(100_000).optional(),
});
export type PrintItemInput = z.infer<typeof PrintItemInput>;

export const PrintFinishingLineInput = z.object({
  serviceId: z.string().min(1),
  qty: z.number().int().min(1).max(1_000_000),
  note: z.string().trim().max(120).nullable().optional(),
});

const Payment = z.object({
  method: z.enum(['cash', 'bank_transfer', 'card']),
  amountMinor: z.number().int().min(1),
});

export const PrintOrderInput = z.object({
  customerId: z.string().nullable().optional(),
  contactName: z.string().trim().max(120).nullable().optional(),
  contactPhone: z.string().trim().max(30).nullable().optional(),
  items: z.array(PrintItemInput).min(1).max(50),
  finishings: z.array(PrintFinishingLineInput).max(50).default([]),
  rush: z.boolean().default(false),
  needsProof: z.boolean().default(false),
  dueAt: z.number().int().nullable().optional(),
  fileRef: z.string().trim().max(300).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  assignedTo: z.string().nullable().optional(),
  discountMinor: z.number().int().min(0).default(0),
  discountReason: z.string().trim().max(200).nullable().optional(),
});
export type PrintOrderInput = z.infer<typeof PrintOrderInput>;

export const buildQuoteInput = z.object({
  items: z.array(PrintItemInput).min(1).max(50),
  finishings: z.array(PrintFinishingLineInput).max(50).default([]),
  rush: z.boolean().default(false),
  discountMinor: z.number().int().min(0).default(0),
});

export const QuickPrintInput = PrintOrderInput.extend({
  payments: z.array(Payment).max(3).default([]),
  debtMinor: z.number().int().min(0).default(0),
});
export type QuickPrintInput = z.infer<typeof QuickPrintInput>;

export const PrintPaymentInput = z.object({
  kind: z.enum(['deposit', 'payment']),
  method: z.enum(['cash', 'bank_transfer', 'card']),
  amountMinor: z.number().int().min(1),
  note: z.string().trim().max(200).nullable().optional(),
});

export const PrintDebtInput = z.object({ amountMinor: z.number().int().min(1), note: z.string().trim().max(200).nullable().optional() });

export const PrintRunInput = z.object({
  itemId: z.string().min(1),
  machineId: z.string().nullable().optional(),
  kind: z.enum(['print', 'reprint']).default('print'),
  copies: z.number().int().min(0).max(100_000),
  spoiledSheets: z.number().int().min(0).max(100_000).default(0),
  reason: z.string().trim().max(200).nullable().optional(),
});

export const PrintStatusInput = z.object({ status: z.enum(PRINT_STATUSES), note: z.string().trim().max(200).nullable().optional() });
export const ProofApproveInput = z.object({ approvedByName: z.string().trim().min(1).max(120), note: z.string().trim().max(200).nullable().optional() });
export const PrintItemAdjustInput = z.object({ pages: z.number().int().min(1).max(100_000), copies: z.number().int().min(1).max(100_000), reason: z.string().trim().min(3).max(200) });
export const PrintCancelInput = z.object({ reason: z.string().trim().min(3).max(200) });
export const PrintDeliveryInput = z.object({
  items: z.array(z.object({ itemId: z.string().min(1), copies: z.number().int().min(1) })).min(1),
  receiverName: z.string().trim().max(120).nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});
export const PrintOrderPatchInput = z.object({
  assignedTo: z.string().nullable().optional(),
  dueAt: z.number().int().nullable().optional(),
  rush: z.boolean().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  fileRef: z.string().trim().max(300).nullable().optional(),
});
export const CounterReadingInput = z.object({
  machineId: z.string().min(1),
  kind: z.enum(['open', 'close']),
  reading: z.number().int().min(0).max(10_000_000_000),
  note: z.string().trim().max(200).nullable().optional(),
});
export const PrintSettingsInput = z.object({
  rushSurchargeBp: z.number().int().min(0).max(20000),
  fileRetentionDays: z.number().int().min(1).max(3650),
  counterToleranceImpressions: z.number().int().min(0).max(100000),
});
export type PrintSettings = z.infer<typeof PrintSettingsInput>;
export const DEFAULT_PRINT_SETTINGS: PrintSettings = { rushSurchargeBp: 0, fileRetentionDays: 30, counterToleranceImpressions: 0 };
