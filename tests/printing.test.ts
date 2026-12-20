// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử nghiệp vụ tiệm in theo mã BR trong docs/02-dac-ta.md.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calcPrintLine, finishingDefaultQty, impressionsOf, pickTier, rushSurcharge, sheetsPerCopy } from '../packages/shared/src/printing.ts';
import { Client, createProduct, idem, makeEnv, openShift, receive, type TestEnv } from './helpers.ts';

let env: TestEnv;
let admin: Client;

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
});
afterEach(async () => {
  await env.close();
});

async function setup() {
  const paper = await createProduct(admin, 'Giấy A4 test', [
    { unit: 'Tờ', factor: 1, retail: 200 },
    { unit: 'Ram', factor: 500, retail: 80000 },
  ]);
  await receive(admin, paper.unitIdByFactor(1), 1000_000, 150); // 1000 tờ, 150đ/tờ
  const bw1 = (
    await admin.ok('POST', '/print/rules', {
      name: 'A4 BW 1 mặt',
      paperSize: 'A4',
      colorMode: 'bw',
      sides: 1,
      paperName: 'A4 70',
      paperProductId: paper.product.id,
      tiers: [
        { minPages: 1, unitPriceMinor: 500 },
        { minPages: 100, unitPriceMinor: 350 },
      ],
    })
  ).id as string;
  const bw2 = (
    await admin.ok('POST', '/print/rules', {
      name: 'A4 BW 2 mặt',
      paperSize: 'A4',
      colorMode: 'bw',
      sides: 2,
      paperName: 'A4 70',
      paperProductId: paper.product.id,
      tiers: [{ minPages: 1, unitPriceMinor: 400 }],
    })
  ).id as string;
  const color = (
    await admin.ok('POST', '/print/rules', { name: 'A4 màu', paperSize: 'A4', colorMode: 'color', sides: 1, paperName: 'A4 70', paperProductId: paper.product.id, tiers: [{ minPages: 1, unitPriceMinor: 3000 }] })
  ).id as string;
  const bind = (await admin.ok('POST', '/print/finishings', { name: 'Đóng gáy', mode: 'per_copy', unitPriceMinor: 15000, unitCostMinor: 5000 })).id as string;
  const m1 = (await admin.ok('POST', '/print/machines', { name: 'Photo BW', colorCapable: false, inkCostBwMinor: 50 })).id as string;
  const m2 = (await admin.ok('POST', '/print/machines', { name: 'Màu', colorCapable: true, inkCostBwMinor: 80, inkCostColorMinor: 700 })).id as string;
  return { paper, bw1, bw2, color, bind, m1, m2 };
}

async function stockSheets(productId: string): Promise<number> {
  const r = await admin.ok<any>('GET', '/inventory/balances');
  const row = r.items.find((x: any) => x.productId === productId);
  return Math.round(row.qtyMilli / 1000);
}

async function makeUser(username: string, role: string, pin: string) {
  await admin.ok('POST', '/admin/users', { username, fullName: username, role, password: 'pass12345', pin, active: true });
  return Client.login(env, username, 'pass12345');
}

describe('Tính giá (hàm thuần)', () => {
  it('BR-01: tiền dòng = giá bậc x số trang x số bản', () => {
    const r = calcPrintLine({ pages: 10, copies: 3, sides: 1, tiers: [{ minPages: 1, unitPriceMinor: 500 }] });
    expect(r).toEqual({ totalPages: 30, sheets: 30, unitPriceMinor: 500, amountMinor: 15000 });
  });
  it('BR-02: chọn bậc theo tổng số trang, áp cho toàn bộ số trang', () => {
    const tiers = [
      { minPages: 100, unitPriceMinor: 350 },
      { minPages: 1, unitPriceMinor: 500 },
      { minPages: 500, unitPriceMinor: 250 },
    ];
    expect(pickTier(tiers, 99).unitPriceMinor).toBe(500);
    expect(pickTier(tiers, 100).unitPriceMinor).toBe(350);
    expect(pickTier(tiers, 1200).unitPriceMinor).toBe(250);
    expect(calcPrintLine({ pages: 50, copies: 2, sides: 1, tiers }).amountMinor).toBe(35000);
  });
  it('BR-03: in hai mặt: số tờ = làm tròn lên (trang / 2) x bản', () => {
    expect(sheetsPerCopy(5, 2)).toBe(3);
    expect(calcPrintLine({ pages: 5, copies: 10, sides: 2, tiers: [{ minPages: 1, unitPriceMinor: 400 }] }).sheets).toBe(30);
  });
  it('BR-04: số lượng gia công mặc định theo cách tính', () => {
    expect(finishingDefaultQty('per_copy', 12, 300)).toBe(12);
    expect(finishingDefaultQty('per_sheet', 12, 300)).toBe(300);
    expect(finishingDefaultQty('per_job', 12, 300)).toBe(1);
  });
  it('BR-05: phụ thu gấp theo phần vạn, làm tròn đồng', () => {
    expect(rushSurcharge(123455, 2000)).toBe(24691);
  });
  it('BR-12: số mặt in = trang x bản + tờ hỏng x số mặt', () => {
    expect(impressionsOf(4, 10, 3, 2)).toBe(46);
  });
});

describe('Đơn in qua API', () => {
  it('BR-01/02: báo giá máy chủ khớp bậc giá và cộng gia công', async () => {
    const s = await setup();
    const q = await admin.ok('POST', '/print/quote', { items: [{ ruleId: s.bw1, pages: 25, copies: 4 }], finishings: [{ serviceId: s.bind, qty: 4 }] });
    expect(q.items[0].unitPriceMinor).toBe(350);
    expect(q.printSubtotalMinor).toBe(35000);
    expect(q.finishingSubtotalMinor).toBe(60000);
    expect(q.totalMinor).toBe(95000);
  });

  it('BR-07: giá chốt vào đơn, đổi bảng giá sau không ảnh hưởng đơn cũ', async () => {
    const s = await setup();
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }] });
    await admin.ok('PUT', `/print/rules/${s.bw1}`, { name: 'A4 BW 1 mặt', paperSize: 'A4', colorMode: 'bw', sides: 1, paperName: 'A4 70', tiers: [{ minPages: 1, unitPriceMinor: 900 }] });
    const d = await admin.ok('GET', `/print/orders/${o.id}`);
    expect(d.items[0].unitPriceMinor).toBe(500);
    expect(d.totalMinor).toBe(5000);
  });

  it('BR-07 + BR-14: chỉnh số lượng sau khi đổi bảng giá vẫn tính theo bậc đã chốt vào đơn', async () => {
    const s = await setup();
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }] });
    const itemId = (await admin.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    await admin.ok('PUT', `/print/rules/${s.bw1}`, { name: 'A4 BW 1 mặt', paperSize: 'A4', colorMode: 'bw', sides: 1, paperName: 'A4 70', tiers: [{ minPages: 1, unitPriceMinor: 900 }] });
    const d = await admin.ok('POST', `/print/orders/${o.id}/items/${itemId}/adjust`, { pages: 10, copies: 10, reason: 'Khách thêm bản' });
    // bậc chốt khi tạo: >=1 trang 500 đ, >=100 trang 350 đ (không phải giá mới 900 đ)
    expect(d.items[0].unitPriceMinor).toBe(350);
    expect(d.totalMinor).toBe(35000);
  });

  it('BR-11: in lấy ngay trừ tồn giấy theo số tờ kể cả tờ hỏng, thu tiền vào ca', async () => {
    const s = await setup();
    await openShift(admin, 0);
    const r = await admin.ok('POST', '/print/quick', { items: [{ ruleId: s.bw2, pages: 5, copies: 10, machineId: s.m1, spoiledSheets: 2 }], payments: [{ method: 'cash', amountMinor: 20000 }] }, { 'idempotency-key': idem() });
    expect(r.totalMinor).toBe(20000);
    expect(await stockSheets(s.paper.product.id)).toBe(1000 - 30 - 2);
    const o = await admin.ok('GET', `/print/orders/${r.id}`);
    expect(o.status).toBe('delivered');
    expect(o.runs[0].impressions).toBe(54); // 5x10 + 2 tờ hỏng x 2 mặt
    expect(o.runs[0].paperCostMinor).toBe(32 * 150);
    const sh = await admin.ok('GET', '/shifts/current');
    expect(sh.printCashMinor).toBe(20000);
    expect(sh.expectedCashMinor).toBe(20000);
  });

  it('BR-11: không đủ giấy thì chặn ghi sản lượng', async () => {
    const s = await setup();
    await openShift(admin, 0);
    const r = await admin.post('/print/quick', { items: [{ ruleId: s.bw1, pages: 1100, copies: 1 }], payments: [{ method: 'cash', amountMinor: 1100 * 250 }] }, { 'idempotency-key': idem() });
    // 1100 trang >= 100 => 350đ; tiền không khớp trước, sửa lại cho đúng rồi kiểm lỗi giấy
    expect(r.statusCode).toBe(422);
    const r2 = await admin.post('/print/quick', { items: [{ ruleId: s.bw1, pages: 1100, copies: 1 }], payments: [{ method: 'cash', amountMinor: 1100 * 350 }] }, { 'idempotency-key': idem() });
    expect(r2.statusCode).toBe(409);
    expect(r2.json().code).toBe('INSUFFICIENT_STOCK');
  });

  it('BR-15/24: in lấy ngay chống gửi trùng (cùng Idempotency-Key chỉ tạo 1 đơn)', async () => {
    const s = await setup();
    await openShift(admin, 0);
    const key = idem();
    const body = { items: [{ ruleId: s.bw1, pages: 2, copies: 1 }], payments: [{ method: 'cash', amountMinor: 1000 }] };
    const a = await admin.ok('POST', '/print/quick', body, { 'idempotency-key': key });
    const b = await admin.ok('POST', '/print/quick', body, { 'idempotency-key': key });
    expect(b.id).toBe(a.id);
    const list = await admin.ok('GET', '/print/orders');
    expect(list.total).toBe(1);
    expect(await stockSheets(s.paper.product.id)).toBe(998);
  });

  it('BR-15: tiền thu + ghi nợ phải bằng tổng đơn; cần mở ca', async () => {
    const s = await setup();
    const noShift = await admin.post('/print/quick', { items: [{ ruleId: s.bw1, pages: 2, copies: 1 }], payments: [{ method: 'cash', amountMinor: 1000 }] }, { 'idempotency-key': idem() });
    expect(noShift.json().code).toBe('SHIFT_REQUIRED');
    await openShift(admin, 0);
    const bad = await admin.post('/print/quick', { items: [{ ruleId: s.bw1, pages: 2, copies: 1 }], payments: [{ method: 'cash', amountMinor: 900 }] }, { 'idempotency-key': idem() });
    expect(bad.statusCode).toBe(422);
  });

  it('BR-06: giảm giá phải có lý do; thu ngân vượt hạn mức cần PIN quản lý', async () => {
    const s = await setup();
    const cashier = await makeUser('thungan', 'cashier', '5555');
    await makeUser('quanly', 'manager', '9999');
    const noReason = await cashier.post('/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }], discountMinor: 100 });
    expect(noReason.statusCode).toBe(422);
    const ok = await cashier.post('/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }], discountMinor: 200, discountReason: 'Khách quen' });
    expect(ok.statusCode).toBe(200); // 4% <= 5%
    const over = await cashier.post('/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }], discountMinor: 1000, discountReason: 'Lỗi in' });
    expect(over.statusCode).toBe(428);
    const ap = await cashier.ok('POST', '/auth/approve', { username: 'quanly', pin: '9999', permission: 'print.adjust' });
    const withPin = await cashier.post('/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }], discountMinor: 1000, discountReason: 'Lỗi in' }, { 'x-approval-token': ap.token });
    expect(withPin.statusCode).toBe(200);
    expect((await admin.ok('GET', `/print/orders/${withPin.json().id}`)).totalMinor).toBe(4000);
  });

  it('BR-08/09: luồng trạng thái; đơn cần duyệt mẫu không vào in khi chưa duyệt', async () => {
    const s = await setup();
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 2, copies: 2 }], needsProof: true });
    const skip = await admin.post(`/print/orders/${o.id}/status`, { status: 'queued' });
    expect(skip.json().code).toBe('PROOF_REQUIRED');
    const jump = await admin.post(`/print/orders/${o.id}/status`, { status: 'done' });
    expect(jump.json().code).toBe('BAD_TRANSITION');
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'proofing' });
    const d = await admin.ok('POST', `/print/orders/${o.id}/proof`, { approvedByName: 'Cô Lan' });
    expect(d.status).toBe('queued');
    expect(d.proofApprovedByName).toBe('Cô Lan');
  });

  it('BR-10/13: ghi sản lượng chuyển sang đang in; xong khi đủ bản; in lại phải có lý do và tính hao hụt', async () => {
    const s = await setup();
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 4, copies: 10 }] });
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'queued' });
    const itemId = (await admin.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    let d = await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 6, spoiledSheets: 1 });
    expect(d.status).toBe('printing');
    const early = await admin.post(`/print/orders/${o.id}/status`, { status: 'done' });
    expect(early.json().code).toBe('NOT_FULLY_PRINTED');
    const over = await admin.post(`/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 5 });
    expect(over.json().code).toBe('OVER_PRINT');
    await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 4 });
    const noReason = await admin.post(`/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, kind: 'reprint', copies: 1 });
    expect(noReason.statusCode).toBe(422);
    d = await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, kind: 'reprint', copies: 1, reason: 'Bản bị mờ' });
    expect(d.items[0].printedCopies).toBe(10);
    d = await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'done' });
    expect(d.status).toBe('done');
    // 10 bản x 4 tờ + 1 hỏng + 4 in lại = 45 tờ
    expect(await stockSheets(s.paper.product.id)).toBe(1000 - 45);
  });

  it('BR-12: máy đen trắng không nhận dòng in màu', async () => {
    const s = await setup();
    const r = await admin.post('/print/orders', { items: [{ ruleId: s.color, pages: 1, copies: 1, machineId: s.m1 }] });
    expect(r.json().code).toBe('MACHINE_NO_COLOR');
  });

  it('BR-14: chỉnh số lượng phải có lý do; sau duyệt cần PIN quản lý; tính lại bậc giá', async () => {
    const s = await setup();
    const cashier = await makeUser('thungan', 'cashier', '5555');
    await makeUser('quanly', 'manager', '9999');
    const o = await cashier.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 5 }] });
    const itemId = (await cashier.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    let d = await cashier.ok('POST', `/print/orders/${o.id}/items/${itemId}/adjust`, { pages: 10, copies: 10, reason: 'Khách thêm bản' });
    expect(d.items[0].unitPriceMinor).toBe(350);
    expect(d.totalMinor).toBe(35000);
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'queued' });
    const need = await cashier.post(`/print/orders/${o.id}/items/${itemId}/adjust`, { pages: 10, copies: 8, reason: 'Khách bớt' });
    expect(need.statusCode).toBe(428);
    const ap = await cashier.ok('POST', '/auth/approve', { username: 'quanly', pin: '9999', permission: 'print.adjust' });
    d = await cashier.ok('POST', `/print/orders/${o.id}/items/${itemId}/adjust`, { pages: 10, copies: 8, reason: 'Khách bớt' }, { 'x-approval-token': ap.token });
    expect(d.totalMinor).toBe(10 * 8 * 500);
    const log = env.ctx.db.all<any>("SELECT * FROM audit_logs WHERE action = 'print.item.adjust'");
    expect(log.length).toBe(2);
    expect(log[1].approver_id).not.toBeNull();
  });

  it('BR-16/18/19: cọc, giao từng phần, lần giao cuối cần thanh toán đủ', async () => {
    const s = await setup();
    await openShift(admin, 0);
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 2, copies: 10 }] }); // 10.000đ
    await admin.ok('POST', `/print/orders/${o.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 4000 }, { 'idempotency-key': idem() });
    const over = await admin.post(`/print/orders/${o.id}/payments`, { kind: 'payment', method: 'cash', amountMinor: 7000 }, { 'idempotency-key': idem() });
    expect(over.json().code).toBe('OVERPAY');
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'queued' });
    const itemId = (await admin.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 6 });
    const tooMany = await admin.post(`/print/orders/${o.id}/deliveries`, { items: [{ itemId, copies: 7 }] });
    expect(tooMany.json().code).toBe('OVER_DELIVER');
    let d = await admin.ok('POST', `/print/orders/${o.id}/deliveries`, { items: [{ itemId, copies: 6 }], receiverName: 'Anh A' });
    expect(d.status).toBe('printing');
    await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 4 });
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'done' });
    const unpaid = await admin.post(`/print/orders/${o.id}/deliveries`, { items: [{ itemId, copies: 4 }] });
    expect(unpaid.json().code).toBe('PAYMENT_REQUIRED');
    await admin.ok('POST', `/print/orders/${o.id}/payments`, { kind: 'payment', method: 'bank_transfer', amountMinor: 6000 }, { 'idempotency-key': idem() });
    d = await admin.ok('POST', `/print/orders/${o.id}/deliveries`, { items: [{ itemId, copies: 4 }] });
    expect(d.status).toBe('delivered');
    expect(d.deliveries.length).toBe(2);
    const sh = await admin.ok('GET', '/shifts/current');
    expect(sh.printCashMinor).toBe(4000);
    expect(sh.printTransferMinor).toBe(6000);
  });

  it('BR-17: ghi nợ khách quen, kiểm hạn mức', async () => {
    const s = await setup();
    const c = await admin.ok('POST', '/customers', { name: 'Trường A', phone: '0901234567', creditLimitMinor: 5000, active: true });
    const noCust = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 2, copies: 1 }] });
    expect((await admin.post(`/print/orders/${noCust.id}/debt`, { amountMinor: 1000 })).statusCode).toBe(422);
    const o = await admin.ok('POST', '/print/orders', { customerId: c.id, items: [{ ruleId: s.bw1, pages: 20, copies: 1 }] }); // 10.000đ
    const cashier = await makeUser('thungan', 'cashier', '5555');
    const over = await cashier.post(`/print/orders/${o.id}/debt`, { amountMinor: 10000 });
    expect(over.statusCode).toBe(428);
    const d = await cashier.ok('POST', `/print/orders/${o.id}/debt`, { amountMinor: 5000 });
    expect(d.debtMinor).toBe(5000);
    expect((await admin.ok('GET', `/customers/${c.id}`)).debtBalanceMinor).toBe(5000);
  });

  it('BR-20: hủy đơn phải có lý do; hoàn tiền bằng phiếu hoàn liên kết, giảm nợ, không hoàn giấy đã in', async () => {
    const s = await setup();
    await openShift(admin, 0);
    const c = await admin.ok('POST', '/customers', { name: 'VP B', phone: '0907654321', creditLimitMinor: null, active: true });
    const o = await admin.ok('POST', '/print/orders', { customerId: c.id, items: [{ ruleId: s.bw1, pages: 2, copies: 10 }] });
    await admin.ok('POST', `/print/orders/${o.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 3000 }, { 'idempotency-key': idem() });
    await admin.ok('POST', `/print/orders/${o.id}/debt`, { amountMinor: 2000 });
    await admin.ok('POST', `/print/orders/${o.id}/status`, { status: 'queued' });
    const itemId = (await admin.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    await admin.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 2 });
    expect((await admin.post(`/print/orders/${o.id}/cancel`, { reason: '' })).statusCode).toBe(422);
    const cashier = await makeUser('thungan', 'cashier', '5555');
    expect((await cashier.post(`/print/orders/${o.id}/cancel`, { reason: 'Khách đổi ý' })).statusCode).toBe(428);
    const d = await admin.ok('POST', `/print/orders/${o.id}/cancel`, { reason: 'Khách đổi ý' });
    expect(d.status).toBe('cancelled');
    expect(d.paidMinor).toBe(0);
    expect(d.payments.find((p: any) => p.kind === 'refund').amountMinor).toBe(-3000);
    expect((await admin.ok('GET', `/customers/${c.id}`)).debtBalanceMinor).toBe(0);
    expect(await stockSheets(s.paper.product.id)).toBe(1000 - 4);
    expect((await admin.ok('GET', '/shifts/current')).printCashMinor).toBe(0);
  });

  it('BR-21: file khách có hạn lưu sau khi giao, quá hạn thì vào danh sách cần xóa', async () => {
    const s = await setup();
    await admin.ok('PUT', '/print/settings', { rushSurchargeBp: 0, fileRetentionDays: 7, counterToleranceImpressions: 0 });
    await openShift(admin, 0);
    const r = await admin.ok('POST', '/print/quick', { items: [{ ruleId: s.bw1, pages: 2, copies: 1 }], fileRef: 'cv.pdf', payments: [{ method: 'cash', amountMinor: 1000 }] }, { 'idempotency-key': idem() });
    expect((await admin.ok('GET', '/print/files-due')).length).toBe(0);
    env.clock.now += 8 * 86_400_000;
    admin = await Client.login(env);
    const due = await admin.ok('GET', '/print/files-due');
    expect(due.map((x: any) => x.id)).toEqual([r.id]);
    await admin.ok('POST', `/print/orders/${r.id}/file-purged`);
    expect((await admin.ok('GET', '/print/files-due')).length).toBe(0);
  });

  it('BR-05: đơn gấp cộng phụ thu theo cài đặt', async () => {
    const s = await setup();
    await admin.ok('PUT', '/print/settings', { rushSurchargeBp: 2000, fileRetentionDays: 30, counterToleranceImpressions: 0 });
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 10, copies: 1 }], rush: true });
    const d = await admin.ok('GET', `/print/orders/${o.id}`);
    expect(d.rushSurchargeMinor).toBe(1000);
    expect(d.totalMinor).toBe(6000);
    const off = await admin.ok('PATCH', `/print/orders/${o.id}`, { rush: false });
    expect(off.totalMinor).toBe(5000);
  });

  it('BR-22/23: số đếm máy theo ca đối chiếu số mặt in đã ghi; lệch thì cảnh báo', async () => {
    const s = await setup();
    const sh = await openShift(admin, 0);
    await admin.ok('POST', '/print/counters', { machineId: s.m1, kind: 'open', reading: 10000 });
    await admin.ok('POST', '/print/quick', { items: [{ ruleId: s.bw1, pages: 10, copies: 3, machineId: s.m1 }], payments: [{ method: 'cash', amountMinor: 15000 }] }, { 'idempotency-key': idem() });
    const lower = await admin.post('/print/counters', { machineId: s.m1, kind: 'close', reading: 9000 });
    expect(lower.statusCode).toBe(422);
    let rec = await admin.ok('POST', '/print/counters', { machineId: s.m1, kind: 'close', reading: 10045 });
    let m = rec.find((x: any) => x.machineId === s.m1);
    expect(m.counted).toBe(45);
    expect(m.recordedImpressions).toBe(30);
    expect(m.gap).toBe(15);
    expect(m.warning).toBe(true);
    const noNote = await admin.post('/print/counters', { machineId: s.m1, kind: 'close', reading: 10030 });
    expect(noNote.statusCode).toBe(422);
    rec = await admin.ok('POST', '/print/counters', { machineId: s.m1, kind: 'close', reading: 10030, note: 'Đọc nhầm' });
    m = rec.find((x: any) => x.machineId === s.m1);
    expect(m.gap).toBe(0);
    expect(m.warning).toBe(false);
    // ca sau: số đầu ca tự lấy số cuối ca trước
    const cur = await admin.ok('GET', '/shifts/current');
    await admin.ok('POST', `/shifts/${cur.id ?? sh.id}/close`, { countedCashMinor: 15000 });
    const sh2 = await openShift(admin, 0);
    const rec2 = await admin.ok('GET', `/print/counters/${sh2.id}`);
    expect(rec2.find((x: any) => x.machineId === s.m1).openReading).toBe(10030);
  });

  it('BR-25: thợ in ghi sản lượng được nhưng không sửa bảng giá, không thu tiền', async () => {
    const s = await setup();
    const op = await makeUser('thoin', 'operator', '1111');
    expect((await op.post('/print/rules', { name: 'x', paperSize: 'A4', colorMode: 'bw', sides: 1, paperName: 'x', tiers: [{ minPages: 1, unitPriceMinor: 1 }] })).statusCode).toBe(403);
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 1, copies: 1 }] });
    await op.ok('POST', `/print/orders/${o.id}/status`, { status: 'queued' });
    const itemId = (await op.ok('GET', `/print/orders/${o.id}`)).items[0].id;
    await op.ok('POST', `/print/orders/${o.id}/runs`, { itemId, machineId: s.m1, copies: 1 });
    expect((await op.post(`/print/orders/${o.id}/payments`, { kind: 'payment', method: 'cash', amountMinor: 500 }, { 'idempotency-key': idem() })).statusCode).toBe(403);
  });

  it('BR-26: báo cáo sản lượng máy, chi phí giấy/mực, lãi đơn; xuất Excel', async () => {
    const s = await setup();
    await openShift(admin, 0);
    await admin.ok('POST', '/print/quick', { items: [{ ruleId: s.bw1, pages: 10, copies: 2, machineId: s.m1, spoiledSheets: 1 }], finishings: [{ serviceId: s.bind, qty: 2 }], payments: [{ method: 'cash', amountMinor: 40000 }] }, { 'idempotency-key': idem() });
    const rep = await admin.ok('GET', '/print/report');
    const m = rep.machines.find((x: any) => x.name === 'Photo BW');
    expect(m.impressions).toBe(21);
    expect(m.inkCostMinor).toBe(21 * 50);
    expect(rep.paper[0].spoiledSheets).toBe(1);
    expect(rep.paper[0].costMinor).toBe(21 * 150);
    // doanh thu 40.000 - giấy 3.150 - mực 1.050 - gia công 10.000
    expect(rep.profit[0].profitMinor).toBe(40000 - 3150 - 1050 - 10000);
    const x = await admin.get('/print/report?format=xlsx');
    expect(x.statusCode).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const y = await admin.get('/print/orders-export?format=xlsx');
    expect(y.statusCode).toBe(200);
  });

  it('BR-26: tổng quan cộng doanh thu in khi giao, tiền theo hình thức; thợ in không thấy số tiền', async () => {
    const s = await setup();
    await openShift(admin, 0);
    await admin.ok('POST', '/print/quick', { items: [{ ruleId: s.bw1, pages: 10, copies: 2, machineId: s.m1 }], payments: [{ method: 'bank_transfer', amountMinor: 10000 }] }, { 'idempotency-key': idem() });
    // đơn hẹn chưa giao: chưa tính doanh thu, nhưng tiền cọc vẫn vào tiền thu trong ngày
    const o = await admin.ok('POST', '/print/orders', { items: [{ ruleId: s.bw1, pages: 1, copies: 10 }] });
    await admin.ok('POST', `/print/orders/${o.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 2000 }, { 'idempotency-key': idem() });
    const d = await admin.ok('GET', '/print/dashboard');
    expect(d.today.revenueMinor).toBe(10000);
    expect(d.today.deliveredOrders).toBe(1);
    expect(d.today.paymentsByMethod).toEqual({ bank_transfer: 10000, cash: 2000 });
    expect(d.last7).toHaveLength(1);
    expect(d.last7[0].netMinor).toBe(10000);
    const op = await makeUser('thoin2', 'operator', '1111');
    const od = await op.ok('GET', '/print/dashboard');
    expect(od.today).toBeNull();
    expect(od.last7).toEqual([]);
    expect(od.activeOrders).toBe(1);
  });

  it('BR-27: dữ liệu mẫu có bảng giá, gia công, máy và một đơn chờ duyệt mẫu', async () => {
    await env.close();
    env = await makeEnv({ sample: true });
    admin = await Client.login(env);
    expect((await admin.ok('GET', '/print/rules')).length).toBeGreaterThanOrEqual(6);
    expect((await admin.ok('GET', '/print/finishings')).length).toBe(5);
    expect((await admin.ok('GET', '/print/machines')).length).toBe(2);
    const list = await admin.ok('GET', '/print/orders?status=active');
    expect(list.total).toBe(1);
  });
});
