// SPDX-License-Identifier: GPL-3.0-or-later
// Số đếm máy photocopy theo ca: nhập số đầu / cuối ca, đối chiếu với số mặt in đã ghi trên đơn để phát hiện in không thu tiền.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, errMsg } from '../../lib/api.ts';
import { dt, num } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { toast, useApp } from '../../lib/store.ts';
import { Alert, Badge, Button, Card, Input, PageHeader, Select, Table } from '../../components/ui.tsx';
import { DateRange, rangeQs, type Range } from '../../components/DateRange.tsx';
import { daysAgoIso, todayIso } from '../../lib/format.ts';

export default function Counters() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const cur = useQuery({ queryKey: ['shift-current'], queryFn: () => api.get<any>('/shifts/current') });
  const [range, setRange] = useState<Range>({ from: daysAgoIso(7), to: todayIso() });
  const shifts = useQuery({ queryKey: ['shifts', rangeQs(range)], queryFn: () => api.get<any[]>(`/shifts?${rangeQs(range)}`) });
  const [shiftId, setShiftId] = useState<string>('');
  const sid = shiftId || cur.data?.id || '';
  const rec = useQuery({ queryKey: ['counters', sid], queryFn: () => api.get<any[]>(`/print/counters/${sid}`), enabled: !!sid });
  const [vals, setVals] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const isCurrent = !!cur.data && sid === cur.data.id;

  const save = async (machineId: string, kind: 'open' | 'close') => {
    const k = machineId + kind;
    try {
      const d = await api.post<any[]>('/print/counters', { machineId, kind, reading: Number(vals[k]), note: notes[k]?.trim() || null });
      qc.setQueryData(['counters', sid], d);
      setVals({ ...vals, [k]: '' });
      toast(t('Đã lưu số đếm'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const cell = (r: any, kind: 'open' | 'close') => {
    const value = kind === 'open' ? r.openReading : r.closeReading;
    const k = r.machineId + kind;
    if (!isCurrent || !can('print.counter')) return num(value);
    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        <span className="tabular text-slate-500">{num(value)}</span>
        <Input type="number" className="w-28" placeholder={t('Số đếm')} value={vals[k] ?? ''} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
        {value !== null && vals[k] && <Input className="w-32" placeholder={t('Lý do sửa')} value={notes[k] ?? ''} onChange={(e) => setNotes({ ...notes, [k]: e.target.value })} />}
        <Button size="sm" disabled={!vals[k]} onClick={() => void save(r.machineId, kind)}>
          {t('Lưu')}
        </Button>
      </div>
    );
  };
  return (
    <div>
      <PageHeader title={t('Số đếm máy theo ca')}>{t('Nhập số đếm trên máy đầu ca và cuối ca. Phần chênh so với số mặt in đã ghi trên đơn là in không ghi đơn (có thể thất thu).')}</PageHeader>
      {!cur.data && !cur.isLoading && (
        <div className="mb-3">
          <Alert kind="info">
            {t('Chưa mở ca, chỉ xem được các ca cũ.')}{' '}
            <Link className="font-semibold underline" to="/shifts">
              {t('Mở ca')}
            </Link>
          </Alert>
        </div>
      )}
      <div data-tour="counters-filter" className="mb-3 flex flex-wrap items-center gap-3">
        <DateRange value={range} onChange={setRange} />
        <Select className="w-80" value={sid} onChange={(e) => setShiftId(e.target.value)}>
          {cur.data && <option value={cur.data.id}>{t('Ca hiện tại · {name}', { name: cur.data.cashierName })}</option>}
          {(shifts.data ?? [])
            .filter((s) => s.id !== cur.data?.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {dt(s.openedAt)} · {s.cashierName}
              </option>
            ))}
        </Select>
      </div>
      <div data-tour="counters-table">
      <Card>
        <Table
          rows={rec.data ?? []}
          rowKey={(r: any) => r.machineId}
          empty={sid ? t('Chưa có máy in. Thêm máy ở Bảng giá in.') : t('Chọn ca')}
          columns={[
            { key: 'm', header: t('Máy'), primary: true, render: (r: any) => `${r.machineCode} · ${r.machineName}` },
            { key: 'o', header: t('Đầu ca'), align: 'right', render: (r: any) => cell(r, 'open') },
            { key: 'c', header: t('Cuối ca'), align: 'right', render: (r: any) => cell(r, 'close') },
            { key: 'n', header: t('Máy đếm'), align: 'right', render: (r: any) => num(r.counted) },
            { key: 'r', header: t('Đã ghi trên đơn'), align: 'right', render: (r: any) => num(r.recordedImpressions) },
            {
              key: 'g',
              header: t('Chênh lệch'),
              align: 'right',
              render: (r: any) => (r.gap === null ? '—' : r.warning ? <Badge color="red">{r.gap}</Badge> : <Badge color="green">{r.gap}</Badge>),
            },
          ]}
        />
      </Card>
      </div>
    </div>
  );
}
