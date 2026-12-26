// SPDX-License-Identifier: GPL-3.0-or-later
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AdjustmentInput,
  ApproveInput,
  CategoryInput,
  ChangePasswordInput,
  CheckoutInput,
  CountCreateInput,
  CountItemsInput,
  CustomerInput,
  DebtPaymentInput,
  DraftAddItemInput,
  DraftCreateInput,
  DraftItemPatchInput,
  DraftPatchInput,
  LoginInput,
  ProductInput,
  ReceiptInput,
  SetupInput,
  ShiftCloseInput,
  ShiftOpenInput,
  StoreSettingsInput,
  SupplierInput,
  UnitInput,
  UserInput,
  VoidInput,
  businessDate,
  startOfBusinessDay,
  zonedDateToEpoch,
  type Permission,
  buildVietQr,
  translate,
  translateMessage,
  type Lang,
  PriceRuleInput,
  FinishingInput,
  MachineInput,
  PrintOrderInput,
  QuickPrintInput,
  PrintPaymentInput,
  PrintDebtInput,
  PrintRunInput,
  PrintStatusInput,
  ProofApproveInput,
  PrintItemAdjustInput,
  PrintCancelInput,
  PrintDeliveryInput,
  PrintOrderPatchInput,
  CounterReadingInput,
  PrintSettingsInput,
  buildQuoteInput,
  PRINT_STATUS_LABELS,
} from '@printing/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { requirePerm } from '../core/context.ts';
import { AppError, badRequest, forbidden } from '../core/errors.ts';
import { safeEqual } from '../core/security.ts';
import { SESSION_COOKIE, reqLang } from './app.ts';
import * as auth from '../application/auth.ts';
import { resetTopPassword, topAccounts } from '../application/recovery.ts';
import * as catalog from '../application/catalog.ts';
import * as partners from '../application/partners.ts';
import * as inventory from '../application/inventory.ts';
import * as shifts from '../application/shifts.ts';
import * as sales from '../application/sales.ts';
import * as reports from '../application/reports.ts';
import * as settings from '../application/settings.ts';
import * as backup from '../application/backup.ts';
import * as ordersExcel from '../application/ordersExcel.ts';
import * as io from '../application/io.ts';
import { writeLauncherConfig, checkForUpdate, diagnostics } from '../application/system.ts';
import { EXIT_INSTALL_UPDATE, prepareInstall, startUpdate, updateState } from '../application/selfUpdate.ts';
import * as printing from '../application/printing.ts';
import { createLabelJob, LabelJobInput, renderLabelJob, LABEL_PRINT_JS } from '../application/labels.ts';

const DISCOUNT_LIMITS = z.object({
  admin: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
  manager: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
  cashier: z.object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() }),
  operator: z
    .object({ lineBp: z.number().int().min(0).max(10000).nullable(), orderBp: z.number().int().min(0).max(10000).nullable(), maxOrderMinor: z.number().int().min(0).nullable() })
    .default({ lineBp: 0, orderBp: 0, maxOrderMinor: 0 }),
});

function nextDay(d: string): string {
  const s = d.replace(/-/g, '');
  const t = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)) + 1));
  return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
}

export async function registerRoutes(app: FastifyInstance, ctx: AppContext, opts: { port: number }): Promise<void> {
  /** Đóng máy chủ sau khi trả lời xong; launcher đọc mã thoát để biết việc tiếp theo. */
  const exitSoon = (code: number) => {
    if (ctx.opts.exit) return ctx.opts.exit(code);
    setTimeout(() => {
      app.close().finally(() => {
        ctx.db.close();
        process.exit(code);
      });
    }, 100);
  };
  const A = (req: FastifyRequest): Actor => req.actor!;
  const need = (req: FastifyRequest, p: Permission) => requirePerm(A(req), p);
  const q = (req: FastifyRequest) => req.query as Record<string, string | undefined>;
  const p = (req: FastifyRequest) => req.params as Record<string, string>;
  const approval = (req: FastifyRequest) => (req.headers['x-approval-token'] as string | undefined) ?? null;
  const range = (req: FastifyRequest) => {
    const tz = ctx.tz();
    const today = businessDate(ctx.now(), tz);
    const from = q(req).from ?? today;
    const to = q(req).to ?? from;
    if (!/^\d{4}-?\d{2}-?\d{2}$/.test(from) || !/^\d{4}-?\d{2}-?\d{2}$/.test(to)) throw badRequest('Khoảng ngày không hợp lệ');
    return { from: zonedDateToEpoch(from, tz), to: zonedDateToEpoch(nextDay(to), tz) };
  };
  const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? Number(v) : d);
  const send = async (reply: any, buf: Buffer | string, filename: string, type: string) =>
    reply.header('Content-Type', type).header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`).send(buf);
  /** Tên file tải về theo ngôn ngữ (khóa từ điển là tên gốc tiếng Việt không dấu). */
  const fname = (lang: Lang, viName: string) => translate(lang, viName);

  const base = '/api/v1';

  // ---------- Health / setup / auth
  app.get(`${base}/health/ready`, async () => ({
    ok: true,
    version: ctx.opts.version,
    setup: auth.isSetupDone(ctx),
    schema: ctx.db.schemaVersion(),
    clockWarning: auth.isSetupDone(ctx) ? ctx.clockWarning() : null,
  }));
  app.get(`${base}/setup/status`, async () => ({
    setup: auth.isSetupDone(ctx),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    mode: ctx.isServer ? 'server' : 'desktop',
    needSetupToken: ctx.isServer && !auth.isSetupDone(ctx),
  }));
  app.post(`${base}/setup`, async (req) => {
    const input = SetupInput.parse(req.body);
    if (ctx.opts.server && !auth.isSetupDone(ctx) && !safeEqual(input.setupToken ?? '', ctx.opts.server.setupToken)) {
      throw new AppError(403, 'BAD_SETUP_TOKEN', 'Mã khởi tạo không đúng. Xem mã trong nhật ký máy chủ (docker compose logs printing).');
    }
    auth.runSetup(ctx, input);
    writeLauncherConfig(ctx);
    if (ctx.opts.server) fs.rmSync(path.join(ctx.opts.dataDir, 'setup-token.txt'), { force: true });
    return { ok: true };
  });

  app.post(`${base}/auth/login`, async (req, reply) => {
    auth.requireSetup(ctx);
    const input = LoginInput.parse(req.body);
    const r = auth.login(ctx, input.username, input.password, req.ip);
    reply.setCookie(SESSION_COOKIE, r.token, { httpOnly: true, sameSite: 'strict', path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.post(`${base}/auth/logout`, async (req, reply) => {
    auth.logout(ctx, A(req));
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure: !!ctx.opts.server?.secureCookie });
    return { ok: true };
  });
  app.get(`${base}/auth/me`, async (req) => {
    const a = A(req);
    const store = ctx.store()!;
    return {
      user: { id: a.userId, username: a.username, fullName: a.fullName, role: a.role },
      permissions: [...a.permissions],
      csrfToken: req.csrf,
      store: { id: store.id, name: store.name, timezone: store.timezone },
    };
  });
  app.post(`${base}/auth/approve`, async (req) => {
    const input = ApproveInput.parse(req.body);
    return auth.approve(ctx, input.username, input.pin, input.permission);
  });
  app.get(`${base}/auth/approvers`, async (req) => auth.approvers(ctx, String(q(req).permission ?? '')));
  app.post(`${base}/auth/change-password`, async (req) => {
    const input = ChangePasswordInput.parse(req.body);
    auth.changePassword(ctx, A(req), input.oldPassword, input.newPassword);
    return { ok: true };
  });

  // ---------- Users
  app.get(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return auth.listUsers(ctx);
  });
  app.post(`${base}/admin/users`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), null, UserInput.parse(req.body)) };
  });
  app.put(`${base}/admin/users/:id`, async (req) => {
    need(req, 'users.manage');
    return { id: auth.saveUser(ctx, A(req), p(req).id!, UserInput.parse(req.body)) };
  });

  // ---------- Settings
  app.get(`${base}/settings`, async () => settings.getStoreSettings(ctx));
  app.put(`${base}/settings`, async (req) => {
    need(req, 'settings.manage');
    settings.saveStoreSettings(ctx, A(req), StoreSettingsInput.parse(req.body));
    writeLauncherConfig(ctx);
    return settings.getStoreSettings(ctx);
  });
  app.get(`${base}/settings/vietqr-test`, async (req) => {
    need(req, 'settings.manage');
    const bin = ctx.getSetting<string | null>('bankBin', null);
    const acc = ctx.getSetting<string | null>('bankAccountNo', null);
    if (!bin || !acc) throw new AppError(409, 'BANK_NOT_CONFIGURED', 'Chưa cấu hình tài khoản ngân hàng');
    return { payload: buildVietQr({ bankBin: bin, accountNo: acc, amountMinor: 10000, content: 'TT THU QR' }) };
  });
  app.get(`${base}/settings/discount-limits`, async () => settings.getDiscountLimits(ctx));
  app.put(`${base}/settings/discount-limits`, async (req) => {
    need(req, 'settings.manage');
    settings.saveDiscountLimits(ctx, A(req), DISCOUNT_LIMITS.parse(req.body));
    return settings.getDiscountLimits(ctx);
  });

  // ---------- Catalog
  app.get(`${base}/categories`, async () => catalog.listCategories(ctx));
  app.post(`${base}/categories`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveCategory(ctx, A(req), null, CategoryInput.parse(req.body)) };
  });
  app.put(`${base}/categories/:id`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveCategory(ctx, A(req), p(req).id!, CategoryInput.parse(req.body)) };
  });
  app.get(`${base}/units`, async () => catalog.listUnits(ctx));
  app.post(`${base}/units`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveUnit(ctx, A(req), null, UnitInput.parse(req.body)) };
  });
  app.put(`${base}/units/:id`, async (req) => {
    need(req, 'products.write');
    return { id: catalog.saveUnit(ctx, A(req), p(req).id!, UnitInput.parse(req.body)) };
  });
  app.get(`${base}/products`, async (req) => {
    need(req, 'products.read');
    const x = q(req);
    return catalog.searchProducts(ctx, {
      q: x.q,
      categoryId: x.categoryId,
      active: (x.active as any) ?? 'active',
      limit: num(x.limit, 50),
      offset: num(x.offset, 0),
    });
  });
  app.get(`${base}/products/lookup`, async (req) => {
    need(req, 'products.read');
    const r = catalog.lookupBarcode(ctx, String(q(req).barcode ?? ''));
    if (!r) throw new AppError(404, 'BARCODE_NOT_FOUND', 'Không tìm thấy mã vạch');
    return r;
  });
  app.get(`${base}/products/:id`, async (req) => {
    need(req, 'products.read');
    return catalog.getProduct(ctx, p(req).id!);
  });
  app.post(`${base}/products`, async (req) => {
    need(req, 'products.write');
    const id = catalog.saveProduct(ctx, A(req), null, ProductInput.parse(req.body));
    return catalog.getProduct(ctx, id);
  });
  app.put(`${base}/products/:id`, async (req) => {
    need(req, 'products.write');
    const id = catalog.saveProduct(ctx, A(req), p(req).id!, ProductInput.parse(req.body));
    return catalog.getProduct(ctx, id);
  });
  app.delete(`${base}/products/:id`, async (req) => {
    need(req, 'products.write');
    catalog.deleteProduct(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.post(`${base}/product-units/:id/internal-barcode`, async (req) => {
    need(req, 'products.write');
    return { barcode: catalog.generateInternalBarcode(ctx, A(req), p(req).id!) };
  });
  app.get(`${base}/products-import/template`, async (req, reply) => {
    need(req, 'products.write');
    const lang = reqLang(req);
    return send(reply, await io.importTemplate(lang), fname(lang, 'mau-nhap-san-pham') + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.post(`${base}/products-import/preview`, async (req) => {
    need(req, 'products.write');
    const r = await io.previewImport(ctx, req.body as Buffer, String(q(req).filename ?? 'file.xlsx'));
    const lang = reqLang(req);
    if (lang !== 'vi') for (const row of r.rows) row.errors = row.errors.map((e) => translateMessage(lang, e));
    return r;
  });
  app.post(`${base}/products-import/commit`, async (req) => {
    need(req, 'products.write');
    if (q(req).withOpening === '1') need(req, 'inventory.receive');
    return io.commitImport(ctx, A(req), req.body as Buffer, String(q(req).filename ?? 'file.xlsx'));
  });

  // ---------- Tem mã vạch
  app.post(`${base}/labels/jobs`, async (req) => {
    need(req, 'labels.print');
    return createLabelJob(ctx, A(req), LabelJobInput.parse(req.body), reqLang(req));
  });
  app.get('/label-print/:token', async (req, reply) => reply.type('text/html; charset=utf-8').send(renderLabelJob(p(req).token!, typeof q(req).lang === 'string' ? reqLang(req) : undefined)));
  app.get('/label-print.js', async (_req, reply) => reply.type('application/javascript; charset=utf-8').send(LABEL_PRINT_JS));

  // ---------- Customers / suppliers / debts
  app.get(`${base}/customer-groups`, async () => partners.listCustomerGroups(ctx));
  app.get(`${base}/customers`, async (req) => {
    need(req, 'customers.read');
    const x = q(req);
    return partners.searchCustomers(ctx, x.q ?? '', { onlyDebt: x.onlyDebt === '1', limit: num(x.limit, 50), offset: num(x.offset, 0) });
  });
  app.get(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getCustomer(ctx, p(req).id!);
  });
  app.post(`${base}/customers`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    if (input.creditLimitMinor !== undefined && input.creditLimitMinor !== null) need(req, 'debt.override_limit');
    if (input.openingDebtMinor) need(req, 'debt.override_limit');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), null, input));
  });
  app.put(`${base}/customers/:id`, async (req) => {
    need(req, 'customers.write');
    const input = CustomerInput.parse(req.body);
    const cur = partners.getCustomer(ctx, p(req).id!);
    if ((input.creditLimitMinor ?? null) !== cur.creditLimitMinor) need(req, 'debt.override_limit');
    return partners.getCustomer(ctx, partners.saveCustomer(ctx, A(req), p(req).id!, input));
  });
  app.get(`${base}/customers/:id/ledger`, async (req) => {
    need(req, 'customers.read');
    return partners.customerLedger(ctx, p(req).id!);
  });
  app.get(`${base}/customers/:id/sales`, async (req) => {
    need(req, 'customers.read');
    return ctx.db
      .all<any>(
        "SELECT id, invoice_no, sold_at, total_minor, debt_minor, status FROM sales WHERE customer_id = ? AND store_id = ? ORDER BY sold_at DESC LIMIT 200",
        p(req).id!,
        ctx.storeId(),
      )
      .map((r) => ({ id: r.id, invoiceNo: r.invoice_no, soldAt: r.sold_at, totalMinor: r.total_minor, debtMinor: r.debt_minor, status: r.status }));
  });
  app.post(`${base}/customers/:id/debt-payments`, async (req) => {
    need(req, 'debt.collect');
    const key = String(req.headers['idempotency-key'] ?? '');
    if (key.length < 8) throw badRequest('Thiếu Idempotency-Key');
    return partners.collectDebt(ctx, A(req), p(req).id!, DebtPaymentInput.parse(req.body), key);
  });
  app.get(`${base}/debt-payments/:id`, async (req) => {
    need(req, 'customers.read');
    return partners.getDebtPayment(ctx, p(req).id!);
  });
  app.get(`${base}/suppliers`, async (req) => {
    need(req, 'inventory.read');
    return partners.searchSuppliers(ctx, q(req).q ?? '');
  });
  app.post(`${base}/suppliers`, async (req) => {
    need(req, 'inventory.receive');
    return { id: partners.saveSupplier(ctx, A(req), null, SupplierInput.parse(req.body)) };
  });
  app.put(`${base}/suppliers/:id`, async (req) => {
    need(req, 'inventory.receive');
    return { id: partners.saveSupplier(ctx, A(req), p(req).id!, SupplierInput.parse(req.body)) };
  });

  // ---------- Inventory
  app.get(`${base}/inventory/receipts`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listReceipts(ctx, { status: q(req).status, limit: num(q(req).limit, 50), offset: num(q(req).offset, 0) });
  });
  app.get(`${base}/inventory/receipts/:id`, async (req) => {
    need(req, 'inventory.read');
    return inventory.getReceipt(ctx, p(req).id!);
  });
  app.post(`${base}/inventory/receipts`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.getReceipt(ctx, inventory.saveReceipt(ctx, A(req), null, ReceiptInput.parse(req.body)));
  });
  app.put(`${base}/inventory/receipts/:id`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.getReceipt(ctx, inventory.saveReceipt(ctx, A(req), p(req).id!, ReceiptInput.parse(req.body)));
  });
  app.post(`${base}/inventory/receipts/:id/confirm`, async (req) => {
    need(req, 'inventory.receive');
    return inventory.confirmReceipt(ctx, A(req), p(req).id!);
  });
  app.post(`${base}/inventory/receipts/:id/cancel`, async (req) => {
    need(req, 'inventory.receive');
    inventory.cancelReceipt(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.get(`${base}/inventory/counts`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listCounts(ctx);
  });
  app.post(`${base}/inventory/counts`, async (req) => {
    need(req, 'inventory.count');
    const input = CountCreateInput.parse(req.body);
    return inventory.getCount(ctx, inventory.createCount(ctx, A(req), input.categoryId ?? null, input.note ?? null));
  });
  app.get(`${base}/inventory/counts/:id`, async (req) => {
    need(req, 'inventory.read');
    return inventory.getCount(ctx, p(req).id!);
  });
  app.patch(`${base}/inventory/counts/:id/items`, async (req) => {
    need(req, 'inventory.count');
    inventory.updateCountItems(ctx, A(req), p(req).id!, CountItemsInput.parse(req.body).items);
    return { ok: true };
  });
  app.post(`${base}/inventory/counts/:id/confirm`, async (req) => {
    need(req, 'inventory.count');
    return inventory.confirmCount(ctx, A(req), p(req).id!, q(req).force === '1');
  });
  app.post(`${base}/inventory/counts/:id/cancel`, async (req) => {
    need(req, 'inventory.count');
    inventory.cancelCount(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.get(`${base}/inventory/adjustments`, async (req) => {
    need(req, 'inventory.read');
    return inventory.listAdjustments(ctx);
  });
  app.post(`${base}/inventory/adjustments`, async (req) => {
    need(req, 'inventory.adjust');
    return inventory.createAdjustment(ctx, A(req), AdjustmentInput.parse(req.body));
  });
  app.get(`${base}/inventory/balances`, async (req, reply) => {
    need(req, 'inventory.read');
    const x = q(req);
    const data = inventory.balances(ctx, { q: x.q, categoryId: x.categoryId, onlyLow: x.onlyLow === '1' });
    if (x.format) {
      const sheet: reports.Sheet = {
        title: 'Ton kho',
        columns: [
          { key: 'sku', header: 'Mã hàng' },
          { key: 'name', header: 'Tên hàng' },
          { key: 'categoryName', header: 'Danh mục' },
          { key: 'unitName', header: 'Đơn vị' },
          { key: 'qtyMilli', header: 'Tồn', type: 'qty' },
          { key: 'avgCostMinor', header: 'Giá vốn BQ', type: 'money' },
          { key: 'valueMinor', header: 'Giá trị tồn', type: 'money' },
        ],
        rows: data.items as any,
      };
      return exportSheet(reply, sheet, x.format, fname(reqLang(req), 'ton-kho'), reqLang(req));
    }
    return data;
  });
  app.get(`${base}/inventory/stock-card/:variantId`, async (req) => {
    need(req, 'inventory.read');
    const r = range(req);
    return inventory.stockCard(ctx, p(req).variantId!, r.from, r.to, reqLang(req));
  });

  // ---------- Shifts
  app.get(`${base}/shifts/current`, async () => {
    const s = shifts.currentShift(ctx);
    return s ? shifts.shiftSummary(ctx, s.id) : null;
  });
  app.post(`${base}/shifts/open`, async (req) => {
    need(req, 'shifts.open_close');
    const id = shifts.openShift(ctx, A(req), ShiftOpenInput.parse(req.body).openingCashMinor);
    return shifts.shiftSummary(ctx, id);
  });
  app.post(`${base}/shifts/:id/close`, async (req) => {
    need(req, 'shifts.open_close');
    const input = ShiftCloseInput.parse(req.body);
    const r = shifts.closeShift(ctx, A(req), p(req).id!, input.countedCashMinor, input.note);
    backup.createBackup(ctx, 'ket-ca', A(req)).catch((e) => req.log.error(e, 'auto backup after shift close failed'));
    return r;
  });
  app.get(`${base}/shifts`, async (req) => {
    const r = range(req);
    return shifts.listShifts(ctx, A(req), r.from, r.to);
  });
  app.get(`${base}/shifts/:id`, async (req) => {
    const s = shifts.shiftSummary(ctx, p(req).id!);
    if (s.cashierId !== A(req).userId) need(req, 'shifts.view_all');
    return s;
  });

  // ---------- Sales
  app.get(`${base}/sales/drafts`, async (req) => {
    need(req, 'sales.create');
    return sales.listOpenDrafts(ctx);
  });
  app.post(`${base}/sales/drafts`, async (req) => sales.createDraft(ctx, A(req), DraftCreateInput.parse(req.body ?? {}).clientRef));
  app.get(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    return sales.getDraft(ctx, p(req).id!);
  });
  app.patch(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    return sales.patchDraft(ctx, A(req), p(req).id!, DraftPatchInput.parse(req.body), approval(req));
  });
  app.delete(`${base}/sales/drafts/:id`, async (req) => {
    need(req, 'sales.create');
    sales.cancelDraft(ctx, A(req), p(req).id!);
    return { ok: true };
  });
  app.post(`${base}/sales/drafts/:id/items`, async (req) => sales.addItem(ctx, A(req), p(req).id!, DraftAddItemInput.parse(req.body)));
  app.patch(`${base}/sales/drafts/:id/items/:itemId`, async (req) => {
    need(req, 'sales.create');
    return sales.patchItem(ctx, A(req), p(req).id!, p(req).itemId!, DraftItemPatchInput.parse(req.body), approval(req));
  });
  app.delete(`${base}/sales/drafts/:id/items/:itemId`, async (req) => {
    need(req, 'sales.create');
    return sales.removeItem(ctx, A(req), p(req).id!, p(req).itemId!);
  });
  app.post(`${base}/sales/drafts/:id/reprice`, async (req) => {
    need(req, 'sales.create');
    return sales.repriceDraft(ctx, A(req), p(req).id!);
  });
  app.get(`${base}/sales/drafts/:id/vietqr`, async (req) => {
    need(req, 'sales.create');
    const amount = num(q(req).amount, 0);
    return sales.draftVietQr(ctx, p(req).id!, amount);
  });
  app.post(`${base}/sales/drafts/:id/checkout`, async (req, reply) => {
    const r = sales.checkout(ctx, A(req), p(req).id!, CheckoutInput.parse(req.body), String(req.headers['idempotency-key'] ?? ''), approval(req));
    return reply.code(201).send(r);
  });
  app.get(`${base}/sales`, async (req) => {
    const r = range(req);
    const x = q(req);
    return sales.listSales(ctx, A(req), { ...r, q: x.q, status: x.status, limit: num(x.limit, 50), offset: num(x.offset, 0) });
  });
  app.get(`${base}/sales/last`, async (req) => ({ id: sales.lastSaleId(ctx, A(req)) }));
  app.get(`${base}/sales/:id`, async (req) => {
    const s = sales.getSale(ctx, p(req).id!);
    return s;
  });
  app.post(`${base}/sales/:id/void`, async (req) => sales.voidSale(ctx, A(req), p(req).id!, VoidInput.parse(req.body).reason, approval(req)));
  app.post(`${base}/sales/:id/print`, async (req) => {
    ctx.audit(A(req), 'sale.print', 'sale', p(req).id!, { reprint: q(req).reprint === '1' });
    return { ok: true };
  });

  // ---------- Reports
  const reportSheet = (kind: string, r: { from: number; to: number }, groupBy: reports.GroupBy, lang: Lang): reports.Sheet => {
    if (kind === 'revenue') {
      return {
        title: 'Doanh thu',
        columns: [
          { key: 'label', header: 'Nhóm' },
          { key: 'orders', header: 'Số đơn', type: 'number' },
          { key: 'qtyMilli', header: 'Số lượng', type: 'qty' },
          { key: 'grossMinor', header: 'Doanh thu gộp', type: 'money' },
          { key: 'discountMinor', header: 'Chiết khấu', type: 'money' },
          { key: 'netMinor', header: 'Doanh thu thuần', type: 'money' },
          { key: 'cogsMinor', header: 'Giá vốn', type: 'money' },
          { key: 'profitMinor', header: 'Lãi gộp', type: 'money' },
        ],
        rows: reports.revenueBy(ctx, r, groupBy, lang) as any,
      };
    }
    if (kind === 'debts') {
      return {
        title: 'Cong no',
        columns: [
          { key: 'code', header: 'Mã KH' },
          { key: 'name', header: 'Khách hàng' },
          { key: 'phone', header: 'SĐT' },
          { key: 'balanceMinor', header: 'Dư nợ', type: 'money' },
          { key: 'creditLimitMinor', header: 'Hạn mức', type: 'money' },
          { key: 'a0', header: 'Dưới 30 ngày', type: 'money' },
          { key: 'a30', header: '30-60 ngày', type: 'money' },
          { key: 'a60', header: 'Trên 60 ngày', type: 'money' },
        ],
        rows: reports.debtReport(ctx).map((d) => ({ ...d, a0: d.aging.d0_30, a30: d.aging.d30_60, a60: d.aging.d60 })),
      };
    }
    if (kind === 'voids') {
      return {
        title: 'Don huy',
        columns: [
          { key: 'invoiceNo', header: 'Số phiếu' },
          { key: 'soldAt', header: 'Giờ bán', type: 'datetime' },
          { key: 'voidedAt', header: 'Giờ hủy', type: 'datetime' },
          { key: 'totalMinor', header: 'Giá trị', type: 'money' },
          { key: 'cashierName', header: 'Thu ngân' },
          { key: 'voidedBy', header: 'Người hủy/duyệt' },
          { key: 'reason', header: 'Lý do' },
        ],
        rows: reports.voidReport(ctx, r) as any,
      };
    }
    throw badRequest('Loại báo cáo không hợp lệ');
  };
  const exportSheet = async (reply: any, sheet: reports.Sheet, format: string, name: string, lang: Lang) => {
    if (format === 'csv') return send(reply, io.sheetToCsv(ctx, sheet, lang), `${name}.csv`, 'text/csv; charset=utf-8');
    return send(reply, await io.sheetToXlsx(ctx, [sheet], lang), `${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  app.get(`${base}/reports/dashboard`, async (req) => {
    const from = startOfBusinessDay(ctx.now(), ctx.tz());
    const to = zonedDateToEpoch(nextDay(businessDate(ctx.now(), ctx.tz())), ctx.tz());
    if (!A(req).permissions.has('reports.view')) {
      return { today: null, top: [], last7: [], low: [], debtTotalMinor: null, openDrafts: 0 };
    }
    return reports.dashboard(ctx, from, to);
  });
  app.get(`${base}/reports/summary`, async (req) => {
    need(req, 'reports.view');
    return reports.revenueSummary(ctx, range(req));
  });
  app.get(`${base}/reports/:kind`, async (req, reply) => {
    need(req, 'reports.view');
    const kind = p(req).kind!;
    const groupBy = (q(req).groupBy ?? 'day') as reports.GroupBy;
    if (!['day', 'cashier', 'product', 'category', 'payment', 'customer'].includes(groupBy)) throw badRequest('groupBy không hợp lệ');
    const r = range(req);
    const lang = reqLang(req);
    if (q(req).format) return exportSheet(reply, reportSheet(kind, r, groupBy, lang), q(req).format!, `${fname(lang, 'bao-cao')}-${kind}-${groupBy}`, lang);
    if (kind === 'revenue') return reports.revenueBy(ctx, r, groupBy, lang);
    if (kind === 'debts') return reports.debtReport(ctx);
    if (kind === 'voids') return reports.voidReport(ctx, r);
    throw badRequest('Loại báo cáo không hợp lệ');
  });

  // ---------- In ấn: bảng giá, gia công, máy
  const idemKey = (req: FastifyRequest) => String(req.headers['idempotency-key'] ?? '');
  app.get(`${base}/print/settings`, async () => printing.getPrintSettings(ctx));
  app.put(`${base}/print/settings`, async (req) => {
    need(req, 'print.pricing');
    return printing.savePrintSettings(ctx, A(req), PrintSettingsInput.parse(req.body));
  });
  app.get(`${base}/print/rules`, async (req) => printing.listRules(ctx, q(req).active === '1'));
  app.post(`${base}/print/rules`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveRule(ctx, A(req), null, PriceRuleInput.parse(req.body)) };
  });
  app.put(`${base}/print/rules/:id`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveRule(ctx, A(req), p(req).id!, PriceRuleInput.parse(req.body)) };
  });
  app.get(`${base}/print/finishings`, async (req) => printing.listFinishings(ctx, q(req).active === '1'));
  app.post(`${base}/print/finishings`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveFinishing(ctx, A(req), null, FinishingInput.parse(req.body)) };
  });
  app.put(`${base}/print/finishings/:id`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveFinishing(ctx, A(req), p(req).id!, FinishingInput.parse(req.body)) };
  });
  app.get(`${base}/print/machines`, async (req) => printing.listMachines(ctx, q(req).active === '1'));
  app.post(`${base}/print/machines`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveMachine(ctx, A(req), null, MachineInput.parse(req.body)) };
  });
  app.put(`${base}/print/machines/:id`, async (req) => {
    need(req, 'print.pricing');
    return { id: printing.saveMachine(ctx, A(req), p(req).id!, MachineInput.parse(req.body)) };
  });
  app.get(`${base}/print/staff`, async () =>
    ctx.db.all<any>('SELECT id, full_name FROM users WHERE active = 1 ORDER BY full_name').map((u) => ({ id: u.id, fullName: u.full_name })),
  );

  // ---------- In ấn: báo giá, đơn
  app.post(`${base}/print/quote`, async (req) => {
    const qt = printing.buildQuote(ctx, buildQuoteInput.parse(req.body));
    return {
      items: qt.items.map((i) => ({ ruleId: i.rule.id, totalPages: i.totalPages, sheets: i.sheets, unitPriceMinor: i.unitPriceMinor, amountMinor: i.amountMinor })),
      finishings: qt.finishings.map((f) => ({ serviceId: f.service.id, qty: f.qty, amountMinor: f.amountMinor })),
      printSubtotalMinor: qt.printSubtotalMinor,
      finishingSubtotalMinor: qt.finishingSubtotalMinor,
      rushSurchargeMinor: qt.rushSurchargeMinor,
      discountMinor: qt.discountMinor,
      totalMinor: qt.totalMinor,
    };
  });
  app.post(`${base}/print/quick`, async (req) => {
    need(req, 'print.create');
    return printing.quickPrint(ctx, A(req), QuickPrintInput.parse(req.body), idemKey(req), approval(req));
  });
  app.get(`${base}/print/orders`, async (req) => {
    const x = q(req);
    const r = x.from || x.to ? range(req) : null;
    return printing.listOrders(ctx, {
      status: x.status,
      q: x.q,
      kind: x.kind,
      rush: x.rush === '1',
      overdue: x.overdue === '1',
      customerId: x.customerId,
      from: r?.from,
      to: r?.to,
      limit: num(x.limit, 50),
      offset: num(x.offset, 0),
    });
  });
  app.post(`${base}/print/orders`, async (req) => {
    need(req, 'print.create');
    const key = idemKey(req);
    return printing.createOrder(ctx, A(req), PrintOrderInput.parse(req.body), key.length >= 8 ? key : null, approval(req));
  });
  app.get(`${base}/print/orders/:id`, async (req) => printing.getOrder(ctx, p(req).id!));
  app.patch(`${base}/print/orders/:id`, async (req) => {
    need(req, 'print.create');
    return printing.patchOrder(ctx, A(req), p(req).id!, PrintOrderPatchInput.parse(req.body));
  });
  app.post(`${base}/print/orders/:id/status`, async (req) => {
    need(req, 'print.produce');
    const input = PrintStatusInput.parse(req.body);
    return printing.setStatus(ctx, A(req), p(req).id!, input.status, input.note);
  });
  app.post(`${base}/print/orders/:id/proof`, async (req) => {
    need(req, 'print.create');
    const input = ProofApproveInput.parse(req.body);
    return printing.approveProof(ctx, A(req), p(req).id!, input.approvedByName, input.note);
  });
  app.post(`${base}/print/orders/:id/runs`, async (req) => {
    need(req, 'print.produce');
    return printing.recordRun(ctx, A(req), p(req).id!, PrintRunInput.parse(req.body));
  });
  app.post(`${base}/print/orders/:id/items/:itemId/adjust`, async (req) => {
    need(req, 'print.create');
    return printing.adjustItem(ctx, A(req), p(req).id!, p(req).itemId!, PrintItemAdjustInput.parse(req.body), approval(req));
  });
  app.post(`${base}/print/orders/:id/payments`, async (req) => {
    need(req, 'print.create');
    return printing.addPayment(ctx, A(req), p(req).id!, PrintPaymentInput.parse(req.body), idemKey(req));
  });
  app.post(`${base}/print/orders/:id/debt`, async (req) => {
    need(req, 'print.create');
    const input = PrintDebtInput.parse(req.body);
    return printing.chargeDebt(ctx, A(req), p(req).id!, input.amountMinor, input.note, approval(req));
  });
  app.post(`${base}/print/orders/:id/deliveries`, async (req) => {
    need(req, 'print.create');
    return printing.deliver(ctx, A(req), p(req).id!, PrintDeliveryInput.parse(req.body));
  });
  app.post(`${base}/print/orders/:id/cancel`, async (req) => {
    need(req, 'print.create');
    return printing.cancelOrder(ctx, A(req), p(req).id!, PrintCancelInput.parse(req.body).reason, approval(req));
  });
  app.post(`${base}/print/orders/:id/file-purged`, async (req) => {
    need(req, 'print.create');
    return printing.markFilePurged(ctx, A(req), p(req).id!);
  });
  app.get(`${base}/print/files-due`, async () => printing.filesDue(ctx));
  app.get(`${base}/print/dashboard`, async (req) => printing.printDashboard(ctx, A(req).permissions.has('reports.view')));

  // ---------- In ấn: số đếm máy theo ca
  app.post(`${base}/print/counters`, async (req) => {
    need(req, 'print.counter');
    return printing.recordCounter(ctx, A(req), CounterReadingInput.parse(req.body));
  });
  app.get(`${base}/print/counters/:shiftId`, async (req) => printing.counterReconciliation(ctx, p(req).shiftId!));

  // ---------- In ấn: báo cáo + xuất Excel
  app.get(`${base}/print/report`, async (req, reply) => {
    need(req, 'reports.view');
    const r = range(req);
    const rep = printing.printReport(ctx, r.from, r.to);
    if (!q(req).format) return rep;
    const lang = reqLang(req);
    const sheets: reports.Sheet[] = [
      {
        title: 'San luong may',
        columns: [
          { key: 'code', header: 'Mã máy' },
          { key: 'name', header: 'Máy' },
          { key: 'runs', header: 'Lượt in', type: 'number' },
          { key: 'impressions', header: 'Số mặt in', type: 'number' },
          { key: 'goodSheets', header: 'Tờ đạt', type: 'number' },
          { key: 'spoiledSheets', header: 'Tờ hỏng', type: 'number' },
          { key: 'reprintCopies', header: 'Bản in lại', type: 'number' },
          { key: 'inkCostMinor', header: 'Chi phí mực', type: 'money' },
        ],
        rows: rep.machines as any,
      },
      {
        title: 'Giay',
        columns: [
          { key: 'paperName', header: 'Loại giấy' },
          { key: 'goodSheets', header: 'Tờ đạt', type: 'number' },
          { key: 'spoiledSheets', header: 'Tờ hỏng', type: 'number' },
          { key: 'reprintSheets', header: 'Tờ in lại', type: 'number' },
          { key: 'costMinor', header: 'Chi phí giấy', type: 'money' },
        ],
        rows: rep.paper as any,
      },
      {
        title: 'Lai don',
        columns: [
          { key: 'orderNo', header: 'Số đơn' },
          { key: 'customerName', header: 'Khách hàng' },
          { key: 'totalMinor', header: 'Doanh thu', type: 'money' },
          { key: 'costMinor', header: 'Chi phí', type: 'money' },
          { key: 'profitMinor', header: 'Lãi', type: 'money' },
        ],
        rows: rep.profit as any,
      },
    ];
    return send(reply, await io.sheetToXlsx(ctx, sheets, lang), `${fname(lang, 'bao-cao-in')}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.get(`${base}/print/orders-export`, async (req, reply) => {
    need(req, 'reports.view');
    const r = range(req);
    const lang = reqLang(req);
    const rows = printing.listOrders(ctx, { status: q(req).status, q: q(req).q, from: r.from, to: r.to, limit: 10000 }).rows.map((o) => ({ ...o, statusLabel: translate(lang, PRINT_STATUS_LABELS[o.status]) }));
    const sheet: reports.Sheet = {
      title: 'Don in',
      columns: [
        { key: 'orderNo', header: 'Số đơn' },
        { key: 'createdAt', header: 'Ngày nhận', type: 'datetime' },
        { key: 'customerName', header: 'Khách hàng' },
        { key: 'statusLabel', header: 'Trạng thái' },
        { key: 'dueAt', header: 'Hẹn trả', type: 'datetime' },
        { key: 'copies', header: 'Số bản', type: 'number' },
        { key: 'totalMinor', header: 'Tổng tiền', type: 'money' },
        { key: 'paidMinor', header: 'Đã thu', type: 'money' },
        { key: 'debtMinor', header: 'Ghi nợ', type: 'money' },
        { key: 'balanceMinor', header: 'Còn lại', type: 'money' },
      ],
      rows: rows as any,
    };
    return exportSheet(reply, sheet, q(req).format ?? 'xlsx', fname(lang, 'don-in'), lang);
  });

  // ---------- Backup
  app.get(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    return { items: backup.listBackups(ctx), status: backup.backupStatus(ctx) };
  });
  app.post(`${base}/admin/backups`, async (req) => {
    need(req, 'backup.create');
    const r = await backup.createBackup(ctx, 'thu-cong', A(req));
    return { ...r, file: path.basename(r.file) };
  });
  app.get(`${base}/admin/backups/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, backup.readBackupFile(ctx, p(req).name!), p(req).name!, 'application/octet-stream');
  });
  app.get(`${base}/admin/orders-excel`, async (req) => {
    need(req, 'backup.create');
    return { enabled: ordersExcel.ordersExcelEnabled(ctx), keep: ordersExcel.ORDERS_EXCEL_KEEP, items: ordersExcel.listOrdersExcel(ctx) };
  });
  app.get(`${base}/admin/orders-excel/:name/download`, async (req, reply) => {
    need(req, 'backup.create');
    return send(reply, ordersExcel.readOrdersExcel(ctx, p(req).name!), p(req).name!, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  app.put(`${base}/admin/backup-password`, async (req) => {
    need(req, 'settings.manage');
    const b = z.object({ password: z.string().min(8).max(128).nullable() }).parse(req.body);
    backup.setBackupPassword(ctx, A(req), b.password);
    return backup.backupStatus(ctx);
  });
  const restoreBody = (req: FastifyRequest): Buffer => {
    const name = q(req).file;
    if (name) return backup.readBackupFile(ctx, name);
    if (!Buffer.isBuffer(req.body)) throw badRequest('Cần gửi file sao lưu');
    return req.body;
  };
  app.post(`${base}/admin/restore/validate`, async (req) => {
    need(req, 'backup.restore');
    const v = backup.validateBackup(ctx, restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return { manifest: v.manifest, warnings: v.warnings.map((w) => translateMessage(reqLang(req), w)) };
  });
  app.post(`${base}/admin/restore`, async (req) => {
    need(req, 'backup.restore');
    const r = await backup.restoreBackup(ctx, A(req), restoreBody(req), (req.headers['x-backup-password'] as string) || undefined);
    return r;
  });

  // ---------- System
  app.get(`${base}/system/info`, async (req) => ({
    version: ctx.opts.version,
    node: process.versions.node,
    sqlite: process.versions.sqlite,
    schema: ctx.db.schemaVersion(),
    dataDir: A(req).permissions.has('settings.manage') ? ctx.opts.dataDir : null,
    backup: backup.backupStatus(ctx),
    clockWarning: ctx.clockWarning(),
    integrity: ctx.getMeta('last_integrity_check'),
    platform: process.platform,
    mode: ctx.isServer ? 'server' : 'desktop',
  }));
  // Cập nhật ngay (bản cài Windows): tải, sao lưu, rồi thoát để launcher mở bộ cài
  app.post(`${base}/system/update/start`, async (req) => {
    need(req, 'settings.manage');
    return startUpdate(ctx);
  });
  app.get(`${base}/system/update/status`, async (req) => {
    need(req, 'settings.manage');
    return updateState(ctx);
  });
  app.post(`${base}/system/update/install`, async (req, reply) => {
    need(req, 'settings.manage');
    const r = await prepareInstall(ctx, A(req));
    reply.send({ ok: true, ...r });
    exitSoon(EXIT_INSTALL_UPDATE);
    return reply;
  });
  app.get(`${base}/system/update-check`, async (req) => {
    const r: Awaited<ReturnType<typeof checkForUpdate>> = await checkForUpdate(ctx);
    return 'error' in r && typeof r.error === 'string' ? { ...r, error: translateMessage(reqLang(req), r.error) } : r;
  });
  app.get(`${base}/system/diagnostics`, async (req, reply) => {
    need(req, 'settings.manage');
    return send(reply, JSON.stringify(diagnostics(ctx), null, 2), fname(reqLang(req), 'chan-doan-printing-holoai') + '.json', 'application/json');
  });
  app.post(`${base}/system/open-external`, async (req) => {
    // Mở trình duyệt TRÊN MÁY CHẠY SERVER: chỉ có nghĩa khi chạy trên một máy.
    if (ctx.isServer) throw forbidden('Chức năng này chỉ dùng khi chạy trên một máy');
    const b = z.object({ path: z.string().regex(/^\/[\w\-/?=&.%]*$/) }).parse(req.body);
    const url = `http://127.0.0.1:${opts.port}${b.path}`;
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, url };
  });

  // ---------- Launcher (xác thực bằng token file cục bộ)
  app.get(`${base}/launcher/status`, async () => {
    const setup = auth.isSetupDone(ctx);
    return {
      version: ctx.opts.version,
      openDrafts: setup ? (ctx.db.get<any>("SELECT COUNT(*) AS n FROM draft_orders WHERE status = 'open' AND EXISTS (SELECT 1 FROM draft_order_items i WHERE i.draft_order_id = draft_orders.id)")!.n as number) : 0,
      shiftOpen: setup ? !!shifts.currentShift(ctx) : false,
    };
  });
  app.post(`${base}/launcher/backup`, async () => {
    if (!auth.isSetupDone(ctx)) return { ok: false };
    const r = await backup.createBackup(ctx, 'thu-cong', null);
    return { ok: true, file: path.basename(r.file), external: r.external, externalError: r.externalError };
  });
  // Đặt lại mật khẩu khi chủ quên (biểu tượng cạnh đồng hồ). Danh sách dạng văn bản: mỗi dòng tên đăng nhập<TAB>họ tên.
  app.get(`${base}/launcher/accounts`, async (_req, reply) => {
    const list = auth.isSetupDone(ctx) ? topAccounts(ctx) : [];
    return reply.type('text/plain; charset=utf-8').send(list.map((a) => `${a.username}\t${a.fullName.replace(/\s+/g, ' ')}\n`).join(''));
  });
  app.post(`${base}/launcher/reset-password`, async (req) => {
    const b = (req.body ?? {}) as { username?: unknown; password?: unknown };
    resetTopPassword(ctx, String(b.username ?? ''), String(b.password ?? ''), 'launcher');
    return { ok: true };
  });
  app.post(`${base}/launcher/shutdown`, async (_req, reply) => {
    if (auth.isSetupDone(ctx)) {
      try {
        await backup.createBackup(ctx, 'thoat', null);
      } catch (e) {
        app.log.error(e);
      }
    }
    reply.send({ ok: true });
    exitSoon(0);
    return reply;
  });

}
