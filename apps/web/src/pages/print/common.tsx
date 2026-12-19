// SPDX-License-Identifier: GPL-3.0-or-later
// Thành phần dùng chung cho màn in ấn: nhập dòng in + gia công, tính giá ngay tại quầy, chọn khách.
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { COLOR_LABELS, FINISHING_MODE_LABELS, PAPER_SIZE_LABELS, PRINT_STATUS_LABELS, calcPrintLine, finishingDefaultQty, rushSurcharge, type PriceTier, type PrintStatus } from '@printing/shared';
import { api } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { Badge, Button, Input, Select } from '../../components/ui.tsx';

export interface Rule {
  id: string;
  code: string;
  name: string;
  paperSize: 'A5' | 'A4' | 'A3' | 'LARGE';
  colorMode: 'bw' | 'color';
  sides: 1 | 2;
  paperName: string;
  paperProductId: string | null;
  paperProductName: string | null;
  paperStockSheets: number | null;
  tiers: PriceTier[];
  active: boolean;
}
export interface Finishing {
  id: string;
  name: string;
  mode: 'per_copy' | 'per_sheet' | 'per_job';
  unitPriceMinor: number;
  unitCostMinor: number;
  active: boolean;
}
export interface Machine {
  id: string;
  code: string;
  name: string;
  colorCapable: boolean;
  inkCostBwMinor: number;
  inkCostColorMinor: number;
  active: boolean;
}
export interface ItemDraft {
  key: string;
  ruleId: string;
  description: string;
  pages: number | null;
  copies: number | null;
  machineId: string;
  spoiledSheets: number | null;
}
export interface FinDraft {
  key: string;
  serviceId: string;
  qty: number | null;
  auto: boolean;
}

let seq = 0;
export const newKey = () => `k${Date.now()}-${++seq}`;

export const sizeLabel = (s: string) => t(PAPER_SIZE_LABELS[s as keyof typeof PAPER_SIZE_LABELS] ?? s);
export const colorLabel = (c: string) => t(COLOR_LABELS[c as keyof typeof COLOR_LABELS] ?? c);
export const sidesLabel = (n: number) => (n === 2 ? t('2 mặt') : t('1 mặt'));
export const finModeLabel = (m: string) => t(FINISHING_MODE_LABELS[m as keyof typeof FINISHING_MODE_LABELS] ?? m);
export const statusLabel = (s: string) => t(PRINT_STATUS_LABELS[s as PrintStatus] ?? s);

const STATUS_COLOR: Record<string, 'slate' | 'green' | 'red' | 'amber' | 'blue'> = {
  received: 'slate',
  proofing: 'amber',
  queued: 'blue',
  printing: 'blue',
  finishing: 'blue',
  done: 'green',
  delivered: 'green',
  cancelled: 'red',
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge color={STATUS_COLOR[status] ?? 'slate'}>{statusLabel(status)}</Badge>;
}

export function usePrintCatalog() {
  const rules = useQuery({ queryKey: ['print-rules', 'active'], queryFn: () => api.get<Rule[]>('/print/rules?active=1') });
  const fins = useQuery({ queryKey: ['print-finishings', 'active'], queryFn: () => api.get<Finishing[]>('/print/finishings?active=1') });
  const machines = useQuery({ queryKey: ['print-machines', 'active'], queryFn: () => api.get<Machine[]>('/print/machines?active=1') });
  const settings = useQuery({ queryKey: ['print-settings'], queryFn: () => api.get<{ rushSurchargeBp: number; fileRetentionDays: number; counterToleranceImpressions: number }>('/print/settings') });
  return { rules: rules.data ?? [], fins: fins.data ?? [], machines: machines.data ?? [], settings: settings.data, loading: rules.isLoading || fins.isLoading || machines.isLoading };
}

export function emptyItem(rules: Rule[], machines: Machine[]): ItemDraft {
  const r = rules[0];
  return { key: newKey(), ruleId: r?.id ?? '', description: '', pages: 1, copies: 1, machineId: pickMachine(machines, r?.colorMode ?? 'bw'), spoiledSheets: 0 };
}
export function pickMachine(machines: Machine[], color: string): string {
  return (machines.find((m) => (color === 'color' ? m.colorCapable : !m.colorCapable)) ?? machines.find((m) => color !== 'color' || m.colorCapable))?.id ?? '';
}

/** Tính giá phía giao diện bằng đúng hàm của máy chủ (máy chủ tính lại khi lưu). */
export function useQuoteCalc(items: ItemDraft[], fins: FinDraft[], rules: Rule[], finishings: Finishing[], rush: boolean, discount: number, rushBp: number) {
  return useMemo(() => {
    const lines = items.map((it) => {
      const r = rules.find((x) => x.id === it.ruleId);
      if (!r || !it.pages || !it.copies) return null;
      return { rule: r, ...calcPrintLine({ pages: it.pages, copies: it.copies, sides: r.sides, tiers: r.tiers }) };
    });
    const totalCopies = items.reduce((a, x) => a + (x.copies ?? 0), 0);
    const totalSheets = lines.reduce((a, x) => a + (x?.sheets ?? 0), 0);
    const finLines = fins.map((f) => {
      const s = finishings.find((x) => x.id === f.serviceId);
      if (!s) return null;
      const qty = f.auto ? finishingDefaultQty(s.mode, Math.max(1, items.length === 1 ? (items[0]!.copies ?? 1) : totalCopies), Math.max(1, totalSheets)) : (f.qty ?? 0);
      return { service: s, qty, amountMinor: qty * s.unitPriceMinor };
    });
    const printSub = lines.reduce((a, x) => a + (x?.amountMinor ?? 0), 0);
    const finSub = finLines.reduce((a, x) => a + (x?.amountMinor ?? 0), 0);
    const surcharge = rush ? rushSurcharge(printSub + finSub, rushBp) : 0;
    return { lines, finLines, printSub, finSub, surcharge, total: Math.max(0, printSub + finSub + surcharge - discount), totalSheets };
  }, [items, fins, rules, finishings, rush, discount, rushBp]);
}

export function ItemsEditor({
  items,
  setItems,
  rules,
  machines,
  calc,
  showSpoiled,
}: {
  items: ItemDraft[];
  setItems: (v: ItemDraft[]) => void;
  rules: Rule[];
  machines: Machine[];
  calc: ReturnType<typeof useQuoteCalc>;
  showSpoiled?: boolean;
}) {
  const up = (k: string, patch: Partial<ItemDraft>) => setItems(items.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-2">
      {items.map((it, i) => {
        const line = calc.lines[i];
        const r = rules.find((x) => x.id === it.ruleId);
        return (
          <div key={it.key} className="rounded-lg border border-slate-200 bg-white p-2">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-12">
              <div className="col-span-2 md:col-span-4">
                <label className="text-xs text-slate-500">{t('Khổ / màu / mặt / giấy')}</label>
                <Select
                  value={it.ruleId}
                  onChange={(e) => {
                    const nr = rules.find((x) => x.id === e.target.value);
                    const m = machines.find((x) => x.id === it.machineId);
                    up(it.key, { ruleId: e.target.value, machineId: nr?.colorMode === 'color' && m && !m.colorCapable ? pickMachine(machines, 'color') : it.machineId });
                  }}
                >
                  {rules.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · {x.paperName}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-slate-500">{t('Số trang')}</label>
                <Input type="number" min={1} value={it.pages ?? ''} onChange={(e) => up(it.key, { pages: e.target.value ? Math.max(1, Math.floor(Number(e.target.value))) : null })} />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-slate-500">{t('Số bản')}</label>
                <Input type="number" min={1} value={it.copies ?? ''} onChange={(e) => up(it.key, { copies: e.target.value ? Math.max(1, Math.floor(Number(e.target.value))) : null })} />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-slate-500">{t('Máy')}</label>
                <Select value={it.machineId} onChange={(e) => up(it.key, { machineId: e.target.value })}>
                  <option value="">—</option>
                  {machines
                    .filter((m) => r?.colorMode !== 'color' || m.colorCapable)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </Select>
              </div>
              {showSpoiled ? (
                <div className="md:col-span-1">
                  <label className="text-xs text-slate-500">{t('Tờ hỏng')}</label>
                  <Input type="number" min={0} value={it.spoiledSheets ?? ''} onChange={(e) => up(it.key, { spoiledSheets: e.target.value ? Math.max(0, Math.floor(Number(e.target.value))) : 0 })} />
                </div>
              ) : (
                <div className="md:col-span-1" />
              )}
              <div className="flex items-end justify-end md:col-span-1">
                <Button variant="ghost" size="sm" disabled={items.length <= 1} onClick={() => setItems(items.filter((x) => x.key !== it.key))} aria-label={t('Xóa dòng')}>
                  <Trash2 size={16} />
                </Button>
              </div>
              <div className="col-span-2 md:col-span-8">
                <Input placeholder={t('Mô tả / tên tài liệu')} value={it.description} onChange={(e) => up(it.key, { description: e.target.value })} />
              </div>
              <div className="col-span-2 flex items-center justify-end text-sm md:col-span-4">
                {line ? (
                  <span className="tabular text-slate-600">
                    {t('{pages} trang × {price}', { pages: line.totalPages, price: money(line.unitPriceMinor) })} ={' '}
                    <b className="text-slate-900">{money(line.amountMinor)}</b>
                    <span className="ml-2 text-xs text-slate-400">{t('{n} tờ', { n: line.sheets })}</span>
                  </span>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </div>
            </div>
          </div>
        );
      })}
      <Button variant="secondary" size="sm" onClick={() => setItems([...items, emptyItem(rules, machines)])}>
        <Plus size={16} /> {t('Thêm dòng in')}
      </Button>
    </div>
  );
}

export function FinishingsEditor({ fins, setFins, finishings, calc }: { fins: FinDraft[]; setFins: (v: FinDraft[]) => void; finishings: Finishing[]; calc: ReturnType<typeof useQuoteCalc> }) {
  const up = (k: string, patch: Partial<FinDraft>) => setFins(fins.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-2">
      {fins.map((f, i) => {
        const l = calc.finLines[i];
        return (
          <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto_auto] items-center gap-2">
            <Select value={f.serviceId} onChange={(e) => up(f.key, { serviceId: e.target.value })}>
              {finishings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {money(s.unitPriceMinor)} / {finModeLabel(s.mode)}
                </option>
              ))}
            </Select>
            <Input
              type="number"
              min={1}
              value={f.auto ? (l?.qty ?? '') : (f.qty ?? '')}
              onChange={(e) => up(f.key, { auto: false, qty: e.target.value ? Math.max(1, Math.floor(Number(e.target.value))) : null })}
            />
            <span className="min-w-24 text-right tabular text-sm font-semibold">{money(l?.amountMinor ?? 0)}</span>
            <Button variant="ghost" size="sm" onClick={() => setFins(fins.filter((x) => x.key !== f.key))} aria-label={t('Xóa dòng')}>
              <Trash2 size={16} />
            </Button>
          </div>
        );
      })}
      {finishings.length > 0 && (
        <Button variant="secondary" size="sm" onClick={() => setFins([...fins, { key: newKey(), serviceId: finishings[0]!.id, qty: null, auto: true }])}>
          <Plus size={16} /> {t('Thêm gia công')}
        </Button>
      )}
    </div>
  );
}

export function finsPayload(fins: FinDraft[], calc: ReturnType<typeof useQuoteCalc>) {
  return fins.map((f, i) => ({ serviceId: f.serviceId, qty: calc.finLines[i]?.qty ?? f.qty ?? 1 })).filter((f) => f.qty > 0);
}
export function itemsPayload(items: ItemDraft[], withSpoiled = false) {
  return items.map((it) => ({
    ruleId: it.ruleId,
    description: it.description.trim() || null,
    pages: it.pages ?? 1,
    copies: it.copies ?? 1,
    machineId: it.machineId || null,
    ...(withSpoiled ? { spoiledSheets: it.spoiledSheets ?? 0 } : {}),
  }));
}

/** Chọn khách quen: gõ tên / số điện thoại, chọn từ danh sách. */
export function CustomerSelect({ value, onChange }: { value: { id: string; name: string; debtBalanceMinor: number; creditLimitMinor: number | null } | null; onChange: (c: any | null) => void }) {
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setDeb(q), 250);
    return () => clearTimeout(h);
  }, [q]);
  const list = useQuery({ queryKey: ['customers-pick', deb], queryFn: () => api.get<any>(`/customers?q=${encodeURIComponent(deb)}&limit=8`), enabled: deb.trim().length > 0 });
  if (value)
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
        <div>
          <div className="font-semibold">{value.name}</div>
          <div className="text-xs text-slate-500">
            {t('Nợ hiện tại {amount}', { amount: money(value.debtBalanceMinor) })}
            {value.creditLimitMinor !== null && ` · ${t('hạn mức {amount}', { amount: money(value.creditLimitMinor) })}`}
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          {t('Bỏ chọn')}
        </Button>
      </div>
    );
  const rows: any[] = list.data?.items ?? [];
  return (
    <div className="relative">
      <Input placeholder={t('Tìm khách quen (tên, SĐT)…')} value={q} onChange={(e) => setQ(e.target.value)} />
      {deb.trim() && rows.length > 0 && (
        <div className="absolute z-20 mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg">
          {rows.map((c) => (
            <button
              key={c.id}
              type="button"
              className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100"
              onClick={() => {
                onChange(c);
                setQ('');
              }}
            >
              <span className="font-medium">{c.name}</span> <span className="text-slate-500">{c.phone ?? ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TotalsBox({ calc, discount, rush }: { calc: ReturnType<typeof useQuoteCalc>; discount: number; rush: boolean }) {
  const row = (label: string, v: number, strong = false) => (
    <div className={strong ? 'flex justify-between text-lg font-semibold' : 'flex justify-between text-sm text-slate-600'}>
      <span>{label}</span>
      <span className="tabular">{money(v)}</span>
    </div>
  );
  return (
    <div className="space-y-1">
      {row(t('Tiền in'), calc.printSub)}
      {row(t('Gia công'), calc.finSub)}
      {rush && row(t('Phụ thu gấp'), calc.surcharge)}
      {discount > 0 && row(t('Giảm giá'), -discount)}
      {row(t('Tổng cộng'), calc.total, true)}
      <div className="text-right text-xs text-slate-400">{t('Tổng {n} tờ giấy', { n: calc.totalSheets })}</div>
    </div>
  );
}

