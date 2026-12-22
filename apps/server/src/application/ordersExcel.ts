// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO: phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, chép ra thư mục ngoài, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import { COLOR_LABELS, PAPER_SIZE_LABELS, PRINT_STATUS_LABELS, businessDate, zonedDateToEpoch } from '@printing/shared';
import type { AppContext } from '../core/context.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { backupDir, externalBackupDir } from './backup.ts';
import { sheetToXlsx } from './io.ts';
import type { Sheet } from './reports.ts';

/** Số file Excel giữ lại (mỗi nơi lưu). */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('backupOrdersExcel', true);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupDir(ctx), 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
const fileName = (day: string) => `${PREFIX}${dashed(day)}.xlsx`;

/** Ngày kinh doanh (YYYYMMDD) cách hôm nay `back` ngày, theo múi giờ cửa hàng. */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = ctx.tz();
  const today = zonedDateToEpoch(businessDate(ctx.now(), tz), tz);
  // Lùi từng ngày theo giờ cửa hàng (an toàn với giờ mùa hè): lấy giữa trưa ngày trước rồi tính lại ngày.
  return businessDate(today - back * 86400_000 + 12 * 3600_000, tz);
}

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày kinh doanh.
 * HOLO Printing: trang Đơn in (đơn quầy in nhanh và đơn hẹn tạo trong ngày theo giờ cửa hàng, cả đơn hủy)
 * + trang Chi tiết in (dòng in và gia công) + trang Tiền thu đơn in (mọi khoản cọc / thu / hoàn trong ngày, kể cả của đơn cũ)
 * + trang Đơn văn phòng phẩm và Chi tiết hàng (hóa đơn bán ở màn Bán văn phòng phẩm theo ngày kinh doanh).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const sid = ctx.storeId();
  const orders = ctx.db.all<Row>(
    `SELECT s.id, s.invoice_no, s.sold_at, s.status, s.customer_name_snapshot, u.full_name AS cashier_name,
            s.gross_minor, s.discount_minor, s.total_minor, s.paid_minor, s.debt_minor, s.note, s.void_reason,
            (SELECT GROUP_CONCAT(p.method, ', ') FROM payments p WHERE p.sale_id = s.id AND p.kind = 'payment') AS methods
     FROM sales s JOIN users u ON u.id = s.cashier_id
     WHERE s.store_id = ? AND s.business_date = ? ORDER BY s.sold_at`,
    sid,
    day,
  );
  const method: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ' };
  const items = ctx.db.all<Row>(
    `SELECT s.invoice_no, i.sku_snapshot, i.name_snapshot, i.unit_name_snapshot, i.qty_milli, i.unit_price_minor,
            i.discount_minor + i.allocated_order_discount_minor AS discount_minor, i.line_total_minor, s.status
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.store_id = ? AND s.business_date = ? ORDER BY s.sold_at, i.sort_order`,
    sid,
    day,
  );
  const tz = ctx.tz();
  const from = zonedDateToEpoch(day, tz);
  const to = zonedDateToEpoch(businessDate(from + 36 * 3600_000, tz), tz);
  const prOrders = ctx.db.all<Row>(
    `SELECT o.*, u.full_name AS creator, c.name AS customer_name
     FROM print_orders o JOIN users u ON u.id = o.created_by LEFT JOIN customers c ON c.id = o.customer_id
     WHERE o.store_id = ? AND o.created_at >= ? AND o.created_at < ? ORDER BY o.created_at`,
    sid,
    from,
    to,
  );
  const prLines = ctx.db.all<Row>(
    `SELECT o.order_no, o.status, 'print' AS t, i.sort_order AS ord, i.rule_name_snapshot AS name, i.paper_size, i.color_mode, i.sides, i.paper_name,
            i.description, i.pages, i.copies, i.total_pages AS qty, i.sheets, i.unit_price_minor, i.amount_minor
     FROM print_order_items i JOIN print_orders o ON o.id = i.order_id
     WHERE o.store_id = ? AND o.created_at >= ? AND o.created_at < ?
     UNION ALL
     SELECT o.order_no, o.status, 'finishing' AS t, 1000 AS ord, f.name_snapshot AS name, NULL, NULL, NULL, NULL,
            f.note, NULL, NULL, f.qty AS qty, NULL, f.unit_price_minor, f.amount_minor
     FROM print_order_finishings f JOIN print_orders o ON o.id = f.order_id
     WHERE o.store_id = ? AND o.created_at >= ? AND o.created_at < ?
     ORDER BY 1, 4`,
    sid,
    from,
    to,
    sid,
    from,
    to,
  );
  const prPays = ctx.db.all<Row>(
    `SELECT p.created_at, p.kind, p.method, p.amount_minor, p.note, o.order_no, u.full_name AS cashier
     FROM print_payments p JOIN print_orders o ON o.id = p.order_id JOIN users u ON u.id = p.created_by
     WHERE p.store_id = ? AND p.created_at >= ? AND p.created_at < ? ORDER BY p.created_at`,
    sid,
    from,
    to,
  );
  const lbl = (m: Record<string, string>, k: unknown) => (k === null || k === undefined ? '' : m[String(k)] ?? String(k));
  const payKind: Record<string, string> = { deposit: 'Cọc', payment: 'Thu', refund: 'Hoàn tiền' };
  return [
    {
      title: 'Đơn in',
      columns: [
        { key: 'orderNo', header: 'Số đơn' },
        { key: 'createdAt', header: 'Giờ nhận', type: 'datetime' },
        { key: 'kind', header: 'Loại' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Số điện thoại' },
        { key: 'rush', header: 'Gấp' },
        { key: 'due', header: 'Hẹn trả', type: 'datetime' },
        { key: 'file', header: 'File / tài liệu' },
        { key: 'print', header: 'Tiền in', type: 'money' },
        { key: 'finishing', header: 'Gia công', type: 'money' },
        { key: 'surcharge', header: 'Phụ thu gấp', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã thu', type: 'money' },
        { key: 'debt', header: 'Ghi nợ', type: 'money' },
        { key: 'creator', header: 'Người nhận đơn' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: prOrders.map((o) => ({
        orderNo: o.order_no,
        createdAt: o.created_at,
        kind: o.kind === 'walkin' ? 'In nhanh tại quầy' : 'Đơn hẹn',
        status: lbl(PRINT_STATUS_LABELS, o.status),
        customer: o.customer_name ?? o.contact_name ?? '',
        phone: o.contact_phone ?? '',
        rush: o.rush ? 'Gấp' : '',
        due: o.due_at,
        file: o.file_ref ?? '',
        print: o.print_subtotal_minor,
        finishing: o.finishing_subtotal_minor,
        surcharge: o.rush_surcharge_minor,
        discount: o.discount_minor,
        total: o.total_minor,
        paid: o.paid_minor,
        debt: o.debt_minor,
        creator: o.creator,
        note: o.status === 'cancelled' ? o.cancel_reason ?? '' : o.note ?? '',
      })),
    },
    {
      title: 'Chi tiết in',
      columns: [
        { key: 'orderNo', header: 'Số đơn' },
        { key: 'type', header: 'Loại dòng' },
        { key: 'name', header: 'Tên' },
        { key: 'spec', header: 'Khổ / màu / mặt / giấy' },
        { key: 'pages', header: 'Số trang', type: 'number' },
        { key: 'copies', header: 'Số bản', type: 'number' },
        { key: 'qty', header: 'Tổng trang / số lượng', type: 'number' },
        { key: 'sheets', header: 'Số tờ', type: 'number' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'amount', header: 'Thành tiền', type: 'money' },
        { key: 'desc', header: 'Mô tả' },
        { key: 'status', header: 'Trạng thái đơn' },
      ],
      rows: prLines.map((l) => ({
        orderNo: l.order_no,
        type: l.t === 'print' ? 'In' : 'Gia công',
        name: l.name,
        spec: l.t === 'print' ? [lbl(PAPER_SIZE_LABELS, l.paper_size), lbl(COLOR_LABELS, l.color_mode), `${l.sides} mặt`, l.paper_name].join(' / ') : '',
        pages: l.pages,
        copies: l.copies,
        qty: l.qty,
        sheets: l.sheets,
        price: l.unit_price_minor,
        amount: l.amount_minor,
        desc: l.description ?? '',
        status: lbl(PRINT_STATUS_LABELS, l.status),
      })),
    },
    {
      title: 'Tiền thu đơn in',
      columns: [
        { key: 'at', header: 'Giờ', type: 'datetime' },
        { key: 'orderNo', header: 'Số đơn' },
        { key: 'kind', header: 'Khoản' },
        { key: 'method', header: 'Hình thức' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'cashier', header: 'Người thu' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: prPays.map((p) => ({
        at: p.created_at,
        orderNo: p.order_no,
        kind: lbl(payKind, p.kind),
        method: lbl(method, p.method),
        amount: p.amount_minor,
        cashier: p.cashier,
        note: p.note ?? '',
      })),
    },
    {
      title: 'Đơn văn phòng phẩm',
      columns: [
        { key: 'invoiceNo', header: 'Số phiếu' },
        { key: 'soldAt', header: 'Giờ bán', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'cashier', header: 'Thu ngân' },
        { key: 'gross', header: 'Tiền hàng', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã trả', type: 'money' },
        { key: 'debt', header: 'Ghi nợ', type: 'money' },
        { key: 'methods', header: 'Hình thức' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: orders.map((o) => ({
        invoiceNo: o.invoice_no,
        soldAt: o.sold_at,
        status: o.status === 'voided' ? 'Đã hủy' : 'Hoàn tất',
        customer: o.customer_name_snapshot ?? '',
        cashier: o.cashier_name,
        gross: o.gross_minor,
        discount: o.discount_minor,
        total: o.total_minor,
        paid: o.paid_minor,
        debt: o.debt_minor,
        methods: String(o.methods ?? '')
          .split(', ')
          .filter(Boolean)
          .map((m) => method[m] ?? m)
          .join(', '),
        note: o.status === 'voided' ? o.void_reason ?? '' : o.note ?? '',
      })),
    },
    {
      title: 'Chi tiết hàng',
      columns: [
        { key: 'invoiceNo', header: 'Số phiếu' },
        { key: 'sku', header: 'Mã hàng' },
        { key: 'name', header: 'Tên hàng' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'qty', header: 'Số lượng', type: 'qty' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Thành tiền', type: 'money' },
        { key: 'status', header: 'Trạng thái' },
      ],
      rows: items.map((i) => ({
        invoiceNo: i.invoice_no,
        sku: i.sku_snapshot,
        name: i.name_snapshot,
        unit: i.unit_name_snapshot,
        qty: i.qty_milli,
        price: i.unit_price_minor,
        discount: i.discount_minor,
        total: i.line_total_minor,
        status: i.status === 'voided' ? 'Đã hủy' : 'Hoàn tất',
      })),
    },
  ];
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const buf = await sheetToXlsx(ctx, sheets);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), buf);
  prune(dir);
  const ext = externalBackupDir(ctx);
  if (ext) {
    try {
      const extDir = path.join(ext, 'excel');
      fs.mkdirSync(extDir, { recursive: true });
      fs.copyFileSync(path.join(dir, name), path.join(extDir, name));
      prune(extDir);
    } catch (e) {
      ctx.setMeta('last_orders_excel_error', (e as Error).message);
    }
  }
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang bán.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

export function listOrdersExcel(ctx: AppContext) {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
