// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn trong Sao lưu, mặc định bật, giữ 5 bản gần nhất.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Client, createProduct, idem, makeEnv, openShift, receive, type TestEnv } from './helpers.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/application/ordersExcel.ts';

let env: TestEnv;
let admin: Client;
const DAY = 86400_000;
// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
});
afterEach(async () => {
  await env.close();
});

async function sellThree() {
  const p = await createProduct(admin, 'Nước ngọt Cola', [{ unit: 'Lon', factor: 1, retail: 10000, wholesale: 9000, barcode: '8930000000011' }]);
  await receive(admin, p.unitIdByFactor(1), 10000, 7000);
  await openShift(admin);
  const d = await admin.ok<any>('POST', '/sales/drafts', {});
  await admin.ok('POST', `/sales/drafts/${d.id}/items`, { barcode: '8930000000011', qtyMilli: 3000 });
  const fresh = await admin.ok<any>('GET', `/sales/drafts/${d.id}`);
  const r = await admin.req(
    'POST',
    `/sales/drafts/${d.id}/checkout`,
    { expectedVersion: fresh.version, payments: [{ method: 'cash', amountMinor: 30000, tenderedMinor: 30000 }], debtMinor: 0 },
    { 'idempotency-key': idem() },
  );
  expect(r.statusCode).toBe(201);
  return r.json();
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có đơn và dòng hàng; chạy lại không xuất trùng', async () => {
    const settings = await admin.ok<any>('GET', '/settings');
    expect(settings.backupOrdersExcel).toBe(true);
    await sellThree();
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]); // ngày đang bán chưa xuất
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(env.ctx), 'DonHang_2026-12-14.xlsx'));
    const orders = wb.getWorksheet('Đơn văn phòng phẩm')!;
    expect(orders.rowCount).toBe(2);
    expect(orders.getRow(2).getCell(8).value).toBe(30000); // Tổng tiền
    expect(orders.getRow(2).getCell(11).value).toBe('Tiền mặt');
    const items = wb.getWorksheet('Chi tiết hàng')!;
    expect(items.rowCount).toBe(2);
    expect(items.getRow(2).getCell(3).value).toBe('Nước ngọt Cola');
    expect(items.getRow(2).getCell(5).value).toBe(3);
    expect(wb.getWorksheet('Đơn in')!.rowCount).toBe(1); // chỉ tiêu đề
  });

  it('đơn in nhanh tại quầy: trang Đơn in, Chi tiết in (dòng in + gia công), Tiền thu đơn in', async () => {
    const paper = await createProduct(admin, 'Giấy A4 test', [{ unit: 'Tờ', factor: 1, retail: 200 }]);
    await receive(admin, paper.unitIdByFactor(1), 1000_000, 150);
    const rule = (await admin.ok<any>('POST', '/print/rules', { name: 'A4 BW 2 mặt', paperSize: 'A4', colorMode: 'bw', sides: 2, paperName: 'A4 70', paperProductId: paper.product.id, tiers: [{ minPages: 1, unitPriceMinor: 400 }] })).id;
    const bind = (await admin.ok<any>('POST', '/print/finishings', { name: 'Đóng gáy', mode: 'per_copy', unitPriceMinor: 15000, unitCostMinor: 5000 })).id;
    await openShift(admin);
    // 5 trang × 10 bản × 400đ = 20.000 + đóng gáy 10 cuốn × 15.000 = 150.000
    const r = await admin.req(
      'POST',
      '/print/quick',
      { items: [{ ruleId: rule, pages: 5, copies: 10 }], finishings: [{ serviceId: bind, qty: 10 }], payments: [{ method: 'cash', amountMinor: 170000 }] },
      { 'idempotency-key': idem() },
    );
    expect(r.statusCode).toBeLessThan(300);
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(env.ctx), 'DonHang_2026-12-14.xlsx'));
    const o = wb.getWorksheet('Đơn in')!;
    expect(o.rowCount).toBe(2);
    expect(o.getRow(2).getCell(3).value).toBe('In nhanh tại quầy');
    expect(o.getRow(2).getCell(10).value).toBe(20000);
    expect(o.getRow(2).getCell(11).value).toBe(150000);
    expect(o.getRow(2).getCell(14).value).toBe(170000);
    const d = wb.getWorksheet('Chi tiết in')!;
    expect(d.rowCount).toBe(3);
    expect(d.getRow(2).getCell(4).value).toBe('A4 / Đen trắng / 2 mặt / A4 70');
    expect(d.getRow(2).getCell(7).value).toBe(50);
    expect(d.getRow(3).getCell(2).value).toBe('Gia công');
    const pay = wb.getWorksheet('Tiền thu đơn in')!;
    expect(pay.rowCount).toBe(2);
    expect(pay.getRow(2).getCell(4).value).toBe('Tiền mặt');
    expect(pay.getRow(2).getCell(5).value).toBe(170000);
    expect(wb.getWorksheet('Đơn văn phòng phẩm')!.rowCount).toBe(1);
  });

  it('API liệt kê và tải về; thu ngân không có quyền; tên file lạ bị chặn', async () => {
    await sellThree();
    env.clock.now += DAY;
    await runDailyOrdersExcel(env.ctx);
    admin = await Client.login(env); // phiên cũ hết hạn sau khi đồng hồ qua ngày
    const list = await admin.ok<any>('GET', '/admin/orders-excel');
    expect(list.enabled).toBe(true);
    expect(list.keep).toBe(5);
    expect(list.items.map((f: any) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await admin.get('/admin/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await admin.get('/admin/orders-excel/..%2Fpos.db/download')).statusCode).toBe(422);
    await admin.ok('POST', '/admin/users', { username: 'thungan', fullName: 'Thu Ngân', role: 'cashier', password: 'cashier123', pin: '5555', active: true });
    const cashier = await Client.login(env, 'thungan', 'cashier123');
    expect((await cashier.get('/admin/orders-excel')).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, cả ở thư mục sao lưu ngoài', async () => {
    const ext = path.join(env.dir, 'usb');
    env.ctx.setSetting('backupExternalDir', ext);
    await sellThree();
    const dir = ordersExcelDir(env.ctx);
    fs.mkdirSync(path.join(ext, 'excel'), { recursive: true });
    for (let d = 1; d <= 6; d++) {
      const n = `DonHang_2026-12-0${d}.xlsx`;
      fs.writeFileSync(path.join(dir, n), 'x');
      fs.writeFileSync(path.join(ext, 'excel', n), 'x');
    }
    fs.writeFileSync(path.join(dir, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.readdirSync(path.join(ext, 'excel')).sort()).toEqual(kept);
    expect(fs.existsSync(path.join(dir, 'ghi-chu.txt'))).toBe(true);
  });

  it('ngày không có đơn không tạo file; tắt tùy chọn thì không xuất', async () => {
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBeNull();
    const s = await admin.ok<any>('GET', '/settings');
    await admin.ok('PUT', '/settings', { ...s, backupOrdersExcel: false, timezone: undefined });
    expect((await admin.ok<any>('GET', '/settings')).backupOrdersExcel).toBe(false);
    await sellThree();
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(env.ctx))).toEqual([]);
  });
});
