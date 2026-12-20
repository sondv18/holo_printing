// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo in: sản lượng máy, giấy dùng / hỏng / in lại, chi phí giấy mực, lãi từng đơn; xuất Excel.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Download } from 'lucide-react';
import { api, download, errMsg } from '../../lib/api.ts';
import { money, monthStartIso, num, todayIso } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { toast } from '../../lib/store.ts';
import { Button, Card, PageHeader, Stat, Table } from '../../components/ui.tsx';
import { DateRange, rangeQs, type Range } from '../../components/DateRange.tsx';
import { StatusBadge } from './common.tsx';

export default function PrintReport() {
  const [range, setRange] = useState<Range>({ from: monthStartIso(), to: todayIso() });
  const q = useQuery({ queryKey: ['print-report', rangeQs(range)], queryFn: () => api.get<any>(`/print/report?${rangeQs(range)}`) });
  const d = q.data;
  return (
    <div>
      <PageHeader
        title={t('Báo cáo in')}
        actions={
          <Button data-tour="print-report-export" variant="secondary" onClick={() => void download(`/print/report?${rangeQs(range)}&format=xlsx`, 'bao-cao-in.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
            <Download size={16} /> {t('Xuất Excel')}
          </Button>
        }
      />
      <div data-tour="print-report-filter" className="mb-4">
        <DateRange value={range} onChange={setRange} />
      </div>
      {/* Ô số liệu luôn có từ lúc vào màn (dữ liệu chưa về thì hiện —): bước hướng dẫn chỉ vào đây không bị bỏ khi bấm ❓ lúc đang tải */}
      <div data-tour="print-report-stats" className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
        <Stat label={t('Doanh thu in')} value={money(d?.summary.revenueMinor)} sub={d ? t('{n} đơn · {w} lấy ngay · {r} gấp', { n: d.summary.orderCount, w: d.summary.walkinCount, r: d.summary.rushCount }) : undefined} />
        <Stat label={t('Chi phí giấy, mực, gia công')} value={money(d?.summary.costMinor)} />
        <Stat label={t('Lãi gộp in')} value={money(d?.summary.profitMinor)} tone="green" />
        <Stat label={t('Đơn hủy')} value={d ? d.summary.cancelledCount : '—'} sub={d ? t('Giảm giá {amount}', { amount: money(d.summary.discountMinor) }) : undefined} tone={d?.summary.cancelledCount ? 'red' : undefined} />
      </div>
      {d && (
        <div className="space-y-4">
          <Card title={t('Sản lượng máy')}>
            <Table
              rows={d.machines}
              rowKey={(r: any) => r.code}
              columns={[
                { key: 'n', header: t('Máy'), primary: true, render: (r: any) => `${r.code} · ${r.name}` },
                { key: 'r', header: t('Lượt in'), align: 'right', render: (r: any) => num(r.runs) },
                { key: 'i', header: t('Số mặt in'), align: 'right', render: (r: any) => num(r.impressions) },
                { key: 'g', header: t('Tờ đạt'), align: 'right', render: (r: any) => num(r.goodSheets) },
                { key: 's', header: t('Tờ hỏng'), align: 'right', render: (r: any) => num(r.spoiledSheets) },
                { key: 'p', header: t('Bản in lại'), align: 'right', render: (r: any) => num(r.reprintCopies) },
                { key: 'k', header: t('Chi phí mực'), align: 'right', render: (r: any) => money(r.inkCostMinor) },
              ]}
            />
          </Card>
          <Card title={t('Giấy')}>
            <Table
              rows={d.paper}
              rowKey={(r: any) => r.paperName}
              columns={[
                { key: 'n', header: t('Loại giấy'), primary: true, render: (r: any) => r.paperName },
                { key: 'g', header: t('Tờ đạt'), align: 'right', render: (r: any) => num(r.goodSheets) },
                { key: 's', header: t('Tờ hỏng'), align: 'right', render: (r: any) => num(r.spoiledSheets) },
                { key: 'r', header: t('Tờ in lại'), align: 'right', render: (r: any) => num(r.reprintSheets) },
                { key: 'c', header: t('Chi phí giấy'), align: 'right', render: (r: any) => money(r.costMinor) },
              ]}
            />
          </Card>
          <Card title={t('Lãi từng đơn')}>
            <Table
              rows={d.profit}
              rowKey={(r: any) => r.id}
              columns={[
                {
                  key: 'n',
                  header: t('Số đơn'),
                  primary: true,
                  render: (r: any) => (
                    <Link className="font-mono text-xs text-brand-700 underline" to={`/print-orders/${r.id}`}>
                      {r.orderNo}
                    </Link>
                  ),
                },
                { key: 'c', header: t('Khách hàng'), render: (r: any) => r.customerName ?? t('Khách lẻ') },
                { key: 's', header: t('Trạng thái'), render: (r: any) => <StatusBadge status={r.status} /> },
                { key: 't', header: t('Doanh thu'), align: 'right', render: (r: any) => money(r.totalMinor) },
                { key: 'k', header: t('Chi phí'), align: 'right', render: (r: any) => money(r.costMinor) },
                { key: 'p', header: t('Lãi'), align: 'right', render: (r: any) => <span className={r.profitMinor < 0 ? 'text-red-600' : ''}>{money(r.profitMinor)}</span> },
              ]}
            />
          </Card>
        </div>
      )}
    </div>
  );
}
