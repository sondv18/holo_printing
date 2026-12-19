// SPDX-License-Identifier: GPL-3.0-or-later
// Bảng giá in theo khổ / màu / mặt / loại giấy với bậc giá theo số trang; dịch vụ gia công; máy in; cài đặt in.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { COLOR_MODES, FINISHING_MODES, PAPER_SIZES } from '@printing/shared';
import { api, errMsg } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { toast, useApp } from '../../lib/store.ts';
import { Badge, Button, Card, Checkbox, Field, Input, Modal, MoneyInput, PageHeader, Select, Table, Tabs } from '../../components/ui.tsx';
import { colorLabel, finModeLabel, sidesLabel, sizeLabel, type Finishing, type Machine, type Rule } from './common.tsx';

type Tab = 'rules' | 'finishings' | 'machines' | 'settings';

export default function PrintPricing() {
  const [tab, setTab] = useState<Tab>('rules');
  return (
    <div>
      <PageHeader title={t('Bảng giá in')}>{t('Giá theo khổ giấy, màu, số mặt, loại giấy và bậc số lượng trang; gia công cộng thêm.')}</PageHeader>
      <div data-tour="pricing-tabs">
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'rules', label: t('Bảng giá in') },
          { value: 'finishings', label: t('Gia công') },
          { value: 'machines', label: t('Máy in') },
          { value: 'settings', label: t('Cài đặt in') },
        ]}
      />
      </div>
      <div className="mt-4">
        {tab === 'rules' && <Rules />}
        {tab === 'finishings' && <Finishings />}
        {tab === 'machines' && <Machines />}
        {tab === 'settings' && <PrintSettingsCard />}
      </div>
    </div>
  );
}

function Rules() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['print-rules', 'all'], queryFn: () => api.get<Rule[]>('/print/rules') });
  const papers = useQuery({ queryKey: ['products', 'papers'], queryFn: () => api.get<any>('/products?limit=200'), enabled: can('products.read') });
  const [edit, setEdit] = useState<any | null>(null);
  const save = async () => {
    try {
      const body = {
        name: edit.name,
        paperSize: edit.paperSize,
        colorMode: edit.colorMode,
        sides: Number(edit.sides),
        paperName: edit.paperName,
        paperProductId: edit.paperProductId || null,
        tiers: edit.tiers.filter((x: any) => x.minPages && x.unitPriceMinor !== null),
        active: edit.active ?? true,
      };
      if (edit.id) await api.put(`/print/rules/${edit.id}`, body);
      else await api.post('/print/rules', body);
      toast(t('Đã lưu bảng giá'));
      void qc.invalidateQueries({ queryKey: ['print-rules'] });
      setEdit(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div>
      {can('print.pricing') && (
        <Button data-tour="pricing-add" className="mb-3" onClick={() => setEdit({ name: '', paperSize: 'A4', colorMode: 'bw', sides: 1, paperName: '', paperProductId: '', tiers: [{ minPages: 1, unitPriceMinor: 500 }], active: true })}>
          <Plus size={16} /> {t('Thêm bảng giá')}
        </Button>
      )}
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={can('print.pricing') ? (r) => setEdit({ ...r, paperProductId: r.paperProductId ?? '', tiers: r.tiers.map((x) => ({ ...x })) }) : undefined}
        columns={[
          { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
          { key: 'n', header: t('Tên'), primary: true, render: (r) => r.name },
          { key: 'k', header: t('Khổ / màu / mặt'), render: (r) => `${sizeLabel(r.paperSize)} · ${colorLabel(r.colorMode)} · ${sidesLabel(r.sides)}` },
          { key: 'p', header: t('Giấy'), render: (r) => `${r.paperName}${r.paperStockSheets !== null ? ` · ${t('tồn {n} tờ', { n: r.paperStockSheets })}` : ''}` },
          { key: 't', header: t('Bậc giá / trang'), render: (r) => r.tiers.map((x) => `≥${x.minPages}: ${money(x.unitPriceMinor)}`).join(' · ') },
          { key: 's', header: '', render: (r) => (!r.active ? <Badge>{t('Ngừng')}</Badge> : null) },
        ]}
      />
      {edit && (
        <Modal open size="lg" onClose={() => setEdit(null)} title={edit.id ? t('Sửa bảng giá') : t('Thêm bảng giá')} footer={<Button onClick={() => void save()} disabled={!edit.name?.trim() || !edit.paperName?.trim() || !edit.tiers.length}>{t('Lưu')}</Button>}>
          <div className="space-y-3">
            <Field label={t('Tên *')}>
              <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('Khổ giấy')}>
                <Select value={edit.paperSize} onChange={(e) => setEdit({ ...edit, paperSize: e.target.value })}>
                  {PAPER_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {sizeLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('Màu')}>
                <Select value={edit.colorMode} onChange={(e) => setEdit({ ...edit, colorMode: e.target.value })}>
                  {COLOR_MODES.map((s) => (
                    <option key={s} value={s}>
                      {colorLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('Số mặt')}>
                <Select value={edit.sides} onChange={(e) => setEdit({ ...edit, sides: Number(e.target.value) })}>
                  <option value={1}>{t('1 mặt')}</option>
                  <option value={2}>{t('2 mặt')}</option>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Loại giấy (in trên phiếu) *')}>
                <Input value={edit.paperName} onChange={(e) => setEdit({ ...edit, paperName: e.target.value })} />
              </Field>
              <Field label={t('Trừ tồn từ sản phẩm giấy')} hint={t('Đơn vị cơ sở của sản phẩm nên là Tờ.')}>
                <Select value={edit.paperProductId} onChange={(e) => setEdit({ ...edit, paperProductId: e.target.value })}>
                  <option value="">{t('Không theo dõi tồn')}</option>
                  {(papers.data?.items ?? []).map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div>
              <div className="mb-1 text-sm font-semibold">{t('Bậc giá theo tổng số trang (trang × bản)')}</div>
              {edit.tiers.map((x: any, i: number) => (
                <div key={i} className="mb-2 flex items-center gap-2">
                  <span className="text-sm text-slate-500">{t('Từ')}</span>
                  <Input
                    type="number"
                    className="w-28"
                    min={1}
                    value={x.minPages}
                    disabled={i === 0}
                    onChange={(e) => setEdit({ ...edit, tiers: edit.tiers.map((y: any, j: number) => (j === i ? { ...y, minPages: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : y)) })}
                  />
                  <span className="text-sm text-slate-500">{t('trang, giá mỗi trang')}</span>
                  <MoneyInput className="w-32" value={x.unitPriceMinor} onChange={(v) => setEdit({ ...edit, tiers: edit.tiers.map((y: any, j: number) => (j === i ? { ...y, unitPriceMinor: v } : y)) })} />
                  {i > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setEdit({ ...edit, tiers: edit.tiers.filter((_: any, j: number) => j !== i) })} aria-label={t('Xóa dòng')}>
                      <Trash2 size={16} />
                    </Button>
                  )}
                </div>
              ))}
              <Button variant="secondary" size="sm" onClick={() => setEdit({ ...edit, tiers: [...edit.tiers, { minPages: (edit.tiers.at(-1)?.minPages ?? 1) * 10, unitPriceMinor: edit.tiers.at(-1)?.unitPriceMinor ?? 0 }] })}>
                <Plus size={16} /> {t('Thêm bậc')}
              </Button>
            </div>
            {edit.id && <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang áp dụng')} />}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Finishings() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['print-finishings', 'all'], queryFn: () => api.get<Finishing[]>('/print/finishings') });
  const [edit, setEdit] = useState<any | null>(null);
  const save = async () => {
    try {
      const body = { name: edit.name, mode: edit.mode, unitPriceMinor: edit.unitPriceMinor ?? 0, unitCostMinor: edit.unitCostMinor ?? 0, active: edit.active ?? true };
      if (edit.id) await api.put(`/print/finishings/${edit.id}`, body);
      else await api.post('/print/finishings', body);
      toast(t('Đã lưu'));
      void qc.invalidateQueries({ queryKey: ['print-finishings'] });
      setEdit(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div>
      {can('print.pricing') && (
        <Button className="mb-3" onClick={() => setEdit({ name: '', mode: 'per_copy', unitPriceMinor: 0, unitCostMinor: 0, active: true })}>
          <Plus size={16} /> {t('Thêm gia công')}
        </Button>
      )}
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={can('print.pricing') ? (r) => setEdit({ ...r }) : undefined}
        columns={[
          { key: 'n', header: t('Tên'), primary: true, render: (r) => r.name },
          { key: 'm', header: t('Cách tính'), render: (r) => finModeLabel(r.mode) },
          { key: 'p', header: t('Giá'), align: 'right', render: (r) => money(r.unitPriceMinor) },
          { key: 'c', header: t('Chi phí vật tư'), align: 'right', render: (r) => money(r.unitCostMinor) },
          { key: 's', header: '', render: (r) => (!r.active ? <Badge>{t('Ngừng')}</Badge> : null) },
        ]}
      />
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? t('Sửa gia công') : t('Thêm gia công')} footer={<Button onClick={() => void save()} disabled={!edit.name?.trim()}>{t('Lưu')}</Button>}>
          <div className="space-y-3">
            <Field label={t('Tên *')}>
              <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t('Cách tính')}>
              <Select value={edit.mode} onChange={(e) => setEdit({ ...edit, mode: e.target.value })}>
                {FINISHING_MODES.map((m) => (
                  <option key={m} value={m}>
                    {finModeLabel(m)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Giá bán')}>
                <MoneyInput value={edit.unitPriceMinor} onChange={(v) => setEdit({ ...edit, unitPriceMinor: v })} />
              </Field>
              <Field label={t('Chi phí vật tư')}>
                <MoneyInput value={edit.unitCostMinor} onChange={(v) => setEdit({ ...edit, unitCostMinor: v })} />
              </Field>
            </div>
            {edit.id && <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang dùng')} />}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Machines() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['print-machines', 'all'], queryFn: () => api.get<Machine[]>('/print/machines') });
  const [edit, setEdit] = useState<any | null>(null);
  const save = async () => {
    try {
      const body = { name: edit.name, colorCapable: !!edit.colorCapable, inkCostBwMinor: edit.inkCostBwMinor ?? 0, inkCostColorMinor: edit.inkCostColorMinor ?? 0, active: edit.active ?? true };
      if (edit.id) await api.put(`/print/machines/${edit.id}`, body);
      else await api.post('/print/machines', body);
      toast(t('Đã lưu'));
      void qc.invalidateQueries({ queryKey: ['print-machines'] });
      setEdit(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div>
      {can('print.pricing') && (
        <Button className="mb-3" onClick={() => setEdit({ name: '', colorCapable: false, inkCostBwMinor: 0, inkCostColorMinor: 0, active: true })}>
          <Plus size={16} /> {t('Thêm máy')}
        </Button>
      )}
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={can('print.pricing') ? (r) => setEdit({ ...r }) : undefined}
        columns={[
          { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
          { key: 'n', header: t('Tên'), primary: true, render: (r) => r.name },
          { key: 'k', header: t('In màu'), render: (r) => (r.colorCapable ? t('Có') : t('Không')) },
          { key: 'b', header: t('Mực đen trắng / mặt'), align: 'right', render: (r) => money(r.inkCostBwMinor) },
          { key: 'm', header: t('Mực màu / mặt'), align: 'right', render: (r) => money(r.inkCostColorMinor) },
          { key: 's', header: '', render: (r) => (!r.active ? <Badge>{t('Ngừng')}</Badge> : null) },
        ]}
      />
      {edit && (
        <Modal open onClose={() => setEdit(null)} title={edit.id ? t('Sửa máy') : t('Thêm máy')} footer={<Button onClick={() => void save()} disabled={!edit.name?.trim()}>{t('Lưu')}</Button>}>
          <div className="space-y-3">
            <Field label={t('Tên *')}>
              <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Checkbox checked={!!edit.colorCapable} onChange={(v) => setEdit({ ...edit, colorCapable: v })} label={t('Máy in được màu')} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('Chi phí mực đen trắng / mặt in')}>
                <MoneyInput value={edit.inkCostBwMinor} onChange={(v) => setEdit({ ...edit, inkCostBwMinor: v })} />
              </Field>
              <Field label={t('Chi phí mực màu / mặt in')}>
                <MoneyInput value={edit.inkCostColorMinor} onChange={(v) => setEdit({ ...edit, inkCostColorMinor: v })} />
              </Field>
            </div>
            {edit.id && <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang dùng')} />}
          </div>
        </Modal>
      )}
    </div>
  );
}

function PrintSettingsCard() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['print-settings'], queryFn: () => api.get<any>('/print/settings') });
  const [v, setV] = useState<any | null>(null);
  useEffect(() => {
    if (q.data && !v) setV({ ...q.data, rushPct: q.data.rushSurchargeBp / 100 });
  }, [q.data, v]);
  if (!v) return null;
  const save = async () => {
    try {
      await api.put('/print/settings', { rushSurchargeBp: Math.round(Number(v.rushPct || 0) * 100), fileRetentionDays: Number(v.fileRetentionDays), counterToleranceImpressions: Number(v.counterToleranceImpressions) });
      toast(t('Đã lưu cài đặt in'));
      void qc.invalidateQueries({ queryKey: ['print-settings'] });
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Card title={t('Cài đặt in')}>
      <div className="grid max-w-2xl gap-3 md:grid-cols-3">
        <Field label={t('Phụ thu đơn gấp (%)')}>
          <Input type="number" min={0} step="0.5" value={v.rushPct} disabled={!can('print.pricing')} onChange={(e) => setV({ ...v, rushPct: e.target.value })} />
        </Field>
        <Field label={t('Giữ file khách tối đa (ngày)')} hint={t('Sau khi giao / hủy, quá hạn sẽ nhắc xóa file.')}>
          <Input type="number" min={1} value={v.fileRetentionDays} disabled={!can('print.pricing')} onChange={(e) => setV({ ...v, fileRetentionDays: e.target.value })} />
        </Field>
        <Field label={t('Lệch số đếm cho phép (mặt in)')}>
          <Input type="number" min={0} value={v.counterToleranceImpressions} disabled={!can('print.pricing')} onChange={(e) => setV({ ...v, counterToleranceImpressions: e.target.value })} />
        </Field>
      </div>
      {can('print.pricing') && (
        <Button className="mt-3" onClick={() => void save()}>
          {t('Lưu')}
        </Button>
      )}
    </Card>
  );
}
