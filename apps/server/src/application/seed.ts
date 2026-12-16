// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử (chọn trong wizard): giấy, văn phòng phẩm, bảng giá in, gia công, máy, khách quen.
// Toàn bộ hàng mẫu có tiền tố mã "DEMO".
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { loadActor } from './auth.ts';
import { saveCategory, saveProduct } from './catalog.ts';
import { confirmReceipt, saveReceipt } from './inventory.ts';
import { saveCustomer, saveSupplier } from './partners.ts';
import { createOrder, saveFinishing, saveMachine, saveRule } from './printing.ts';

export function seedSampleData(ctx: AppContext, adminId: string): void {
  const actor = loadActor(ctx, adminId, 'seed')!;
  const unit = (name: string) => ctx.db.get<Row>('SELECT id FROM units WHERE name = ?', name)!.id as string;
  const cat = {
    paper: saveCategory(ctx, actor, null, { name: 'Giấy in', active: true }),
    office: saveCategory(ctx, actor, null, { name: 'Văn phòng phẩm', active: true }),
  };
  const P = (sku: string, name: string, categoryId: string, units: { u: string; f: number; retail: number; whole?: number; bc?: string }[]) =>
    saveProduct(ctx, actor, null, {
      sku,
      name,
      categoryId,
      trackInventory: true,
      active: true,
      units: units.map((x) => ({
        unitId: unit(x.u),
        factor: x.f,
        isBase: x.f === 1,
        retailPriceMinor: x.retail,
        wholesalePriceMinor: x.whole ?? null,
        barcodes: x.bc ? [x.bc] : [],
        active: true,
      })),
    });
  const ids: Record<string, string> = {};
  ids.a4 = P('DEMO01', 'Giấy A4 70gsm', cat.paper, [
    { u: 'Tờ', f: 1, retail: 200 },
    { u: 'Ram', f: 500, retail: 85000, whole: 80000, bc: '2000000000015' },
  ]);
  ids.a3 = P('DEMO02', 'Giấy A3 70gsm', cat.paper, [
    { u: 'Tờ', f: 1, retail: 400 },
    { u: 'Ram', f: 500, retail: 170000, whole: 160000, bc: '2000000000022' },
  ]);
  ids.a5 = P('DEMO03', 'Giấy A5 70gsm', cat.paper, [
    { u: 'Tờ', f: 1, retail: 100 },
    { u: 'Ram', f: 500, retail: 45000, bc: '2000000000039' },
  ]);
  ids.couche = P('DEMO04', 'Giấy couché A4 150gsm', cat.paper, [
    { u: 'Tờ', f: 1, retail: 1500 },
    { u: 'Ram', f: 250, retail: 300000, bc: '2000000000046' },
  ]);
  ids.pen = P('DEMO05', 'Bút bi xanh', cat.office, [
    { u: 'Cái', f: 1, retail: 5000, bc: '2000000000053' },
    { u: 'Hộp', f: 20, retail: 90000, bc: '2000000000060' },
  ]);
  ids.folder = P('DEMO06', 'Bìa hồ sơ nhựa A4', cat.office, [{ u: 'Cái', f: 1, retail: 8000, bc: '2000000000077' }]);
  ids.cover = P('DEMO07', 'Bìa kiếng đóng gáy A4', cat.office, [{ u: 'Tờ', f: 1, retail: 2000, bc: '2000000000084' }]);

  const sup = saveSupplier(ctx, actor, null, { name: 'Đại lý giấy Mẫu', phone: '0900000000', address: null, note: 'Dữ liệu mẫu', active: true });
  const wholesale = ctx.db.get<Row>("SELECT id FROM customer_groups WHERE code = 'SI'")!.id as string;
  const school = saveCustomer(ctx, actor, null, {
    name: 'Trường THCS Mẫu',
    phone: '0911111111',
    groupId: wholesale,
    creditLimitMinor: 5000000,
    address: null,
    taxCode: null,
    note: 'Khách quen, thanh toán cuối tháng',
    active: true,
  });
  saveCustomer(ctx, actor, null, { name: 'Văn phòng Công ty Mẫu', phone: '0922222222', groupId: wholesale, creditLimitMinor: 3000000, address: null, taxCode: null, note: null, active: true });
  saveCustomer(ctx, actor, null, { name: 'Bạn Sinh Viên (mẫu)', phone: '0933333333', groupId: null, creditLimitMinor: null, address: null, taxCode: null, note: null, active: true });

  const baseUnitOf = (productId: string) =>
    ctx.db.get<Row>('SELECT pu.id FROM product_units pu JOIN product_variants v ON v.id = pu.variant_id WHERE v.product_id = ? AND pu.is_base = 1', productId)!.id as string;
  const rid = saveReceipt(ctx, actor, null, {
    supplierId: sup,
    note: 'Tồn đầu kỳ (dữ liệu mẫu)',
    items: [
      { productUnitId: baseUnitOf(ids.a4), qtyMilli: 10000_000, unitCostMinor: 150 },
      { productUnitId: baseUnitOf(ids.a3), qtyMilli: 2000_000, unitCostMinor: 300 },
      { productUnitId: baseUnitOf(ids.a5), qtyMilli: 2000_000, unitCostMinor: 80 },
      { productUnitId: baseUnitOf(ids.couche), qtyMilli: 500_000, unitCostMinor: 1100 },
      { productUnitId: baseUnitOf(ids.pen), qtyMilli: 100_000, unitCostMinor: 3500 },
      { productUnitId: baseUnitOf(ids.folder), qtyMilli: 50_000, unitCostMinor: 5000 },
      { productUnitId: baseUnitOf(ids.cover), qtyMilli: 300_000, unitCostMinor: 1000 },
    ],
  });
  confirmReceipt(ctx, actor, rid);

  const R = (name: string, paperSize: 'A5' | 'A4' | 'A3' | 'LARGE', colorMode: 'bw' | 'color', sides: 1 | 2, paperName: string, paperProductId: string | null, tiers: [number, number][]) =>
    saveRule(ctx, actor, null, { name, paperSize, colorMode, sides, paperName, paperProductId, tiers: tiers.map(([minPages, unitPriceMinor]) => ({ minPages, unitPriceMinor })), active: true });
  const rA4bw1 = R('A4 đen trắng 1 mặt', 'A4', 'bw', 1, 'A4 70gsm', ids.a4, [
    [1, 500],
    [100, 350],
    [500, 250],
  ]);
  R('A4 đen trắng 2 mặt', 'A4', 'bw', 2, 'A4 70gsm', ids.a4, [
    [1, 400],
    [100, 300],
    [500, 200],
  ]);
  R('A4 màu 1 mặt', 'A4', 'color', 1, 'A4 70gsm', ids.a4, [
    [1, 3000],
    [50, 2500],
    [200, 2000],
  ]);
  R('A4 màu couché 150gsm', 'A4', 'color', 1, 'Couché 150gsm', ids.couche, [
    [1, 5000],
    [100, 4000],
  ]);
  R('A3 đen trắng 1 mặt', 'A3', 'bw', 1, 'A3 70gsm', ids.a3, [
    [1, 1000],
    [100, 800],
  ]);
  R('A3 màu 1 mặt', 'A3', 'color', 1, 'A3 70gsm', ids.a3, [
    [1, 6000],
    [50, 5000],
  ]);
  R('A5 đen trắng 1 mặt', 'A5', 'bw', 1, 'A5 70gsm', ids.a5, [
    [1, 300],
    [200, 200],
  ]);
  R('Khổ lớn màu (A1 poster)', 'LARGE', 'color', 1, 'Giấy cuộn PP', null, [
    [1, 40000],
    [10, 35000],
  ]);

  const binding = saveFinishing(ctx, actor, null, { name: 'Đóng gáy lò xo', mode: 'per_copy', unitPriceMinor: 15000, unitCostMinor: 5000, active: true });
  saveFinishing(ctx, actor, null, { name: 'Ép plastic A4', mode: 'per_sheet', unitPriceMinor: 5000, unitCostMinor: 1500, active: true });
  saveFinishing(ctx, actor, null, { name: 'Cắt xén', mode: 'per_job', unitPriceMinor: 10000, unitCostMinor: 0, active: true });
  saveFinishing(ctx, actor, null, { name: 'Bế (cấn, cắt khuôn)', mode: 'per_job', unitPriceMinor: 50000, unitCostMinor: 15000, active: true });
  saveFinishing(ctx, actor, null, { name: 'Đóng cuốn bìa mềm', mode: 'per_copy', unitPriceMinor: 25000, unitCostMinor: 8000, active: true });

  const m1 = saveMachine(ctx, actor, null, { name: 'Photocopy đen trắng', colorCapable: false, inkCostBwMinor: 60, inkCostColorMinor: 0, active: true });
  saveMachine(ctx, actor, null, { name: 'Máy in màu laser', colorCapable: true, inkCostBwMinor: 80, inkCostColorMinor: 700, active: true });

  createOrder(
    ctx,
    actor,
    {
      customerId: school,
      contactName: 'Cô Lan (văn phòng trường)',
      contactPhone: null,
      items: [{ ruleId: rA4bw1, description: 'Đề kiểm tra Toán 8 (mẫu)', pages: 4, copies: 120, machineId: m1 }],
      finishings: [{ serviceId: binding, qty: 2, note: 'Đóng 2 cuốn lưu trữ' }],
      rush: false,
      needsProof: true,
      dueAt: ctx.now() + 2 * 86_400_000,
      fileRef: 'de-toan-8.pdf (qua email)',
      note: 'Dữ liệu mẫu',
      assignedTo: null,
      discountMinor: 0,
      discountReason: null,
    },
    null,
  );
}
