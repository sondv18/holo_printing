// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu đơn in: hóa đơn in lấy ngay hoặc phiếu hẹn (giấy biên nhận) đơn in theo hẹn.
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { dt, money, methodLabel } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { colorLabel, sidesLabel, sizeLabel, statusLabel } from '../pages/print/common.tsx';
import { Line, PrintShell } from './PrintShell.tsx';

export default function PrintJob() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['print-job', id], queryFn: () => api.get<any>(`/print/orders/${id}`) });
  const o = q.data;
  return (
    <PrintShell ready={!!o}>
      {() =>
        o && (
          <>
            <div className="c big">{o.kind === 'walkin' ? t('HÓA ĐƠN IN ẤN') : t('PHIẾU HẸN ĐƠN IN')}</div>
            <div className="c">{t('Số: {no}', { no: o.orderNo })}</div>
            <div className="c">{dt(o.createdAt)}</div>
            <hr />
            {(o.customer || o.contactName) && <div>{t('Khách hàng: {name}', { name: o.customer?.name ?? o.contactName })}</div>}
            {o.dueAt && <div>{t('Hẹn trả: {time}', { time: dt(o.dueAt) })}</div>}
            {o.rush && <div>{t('ĐƠN GẤP')}</div>}
            {o.kind !== 'walkin' && <div>{t('Trạng thái: {s}', { s: statusLabel(o.status) })}</div>}
            <hr />
            {o.items.map((i: any) => (
              <div key={i.id}>
                <div>
                  {i.description || i.ruleName} · {sizeLabel(i.paperSize)} {colorLabel(i.colorMode)} {sidesLabel(i.sides)}
                </div>
                <Line l={`${i.pages} ${t('trang')} × ${i.copies} ${t('bản')} × ${money(i.unitPriceMinor)}`} r={money(i.amountMinor)} />
              </div>
            ))}
            {o.finishings.map((f: any) => (
              <Line key={f.id} l={`${f.name} × ${f.qty}`} r={money(f.amountMinor)} />
            ))}
            <hr />
            {o.rushSurchargeMinor > 0 && <Line l={t('Phụ thu gấp')} r={money(o.rushSurchargeMinor)} />}
            {o.discountMinor > 0 && <Line l={t('Giảm giá')} r={money(-o.discountMinor)} />}
            <Line l={t('Tổng cộng')} r={money(o.totalMinor)} b />
            {o.payments.map((p: any) => (
              <Line key={p.id} l={`${p.kind === 'deposit' ? t('Đặt cọc') : p.kind === 'refund' ? t('Hoàn tiền') : t('Đã thu')} (${methodLabel(p.method)})`} r={money(p.amountMinor)} />
            ))}
            {o.debtMinor > 0 && <Line l={t('Ghi nợ')} r={money(o.debtMinor)} />}
            <Line l={t('Còn phải trả')} r={money(o.balanceMinor)} b />
            <hr />
            <div className="c">{t('Cảm ơn quý khách!')}</div>
            <div style={{ height: 24 }} />
          </>
        )
      }
    </PrintShell>
  );
}
