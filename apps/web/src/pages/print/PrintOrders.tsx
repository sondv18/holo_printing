// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn in theo hẹn: danh sách (lọc trạng thái, gấp, quá hẹn, tìm kiếm, xuất Excel) + tạo đơn mới (nhận file, báo giá, cọc).
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Download, Plus } from 'lucide-react';
import { PRINT_STATUSES } from '@printing/shared';
import { api, download, errMsg, newIdemKey } from '../../lib/api.ts';
import { dt, money, monthStartIso, todayIso } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { toast, useApp } from '../../lib/store.ts';
import { Badge, Button, Card, Checkbox, Field, Input, Modal, MoneyInput, PageHeader, Pager, Select, Table, Textarea } from '../../components/ui.tsx';
import { DateTime24 } from '../../components/DateTime24.tsx';
import { CustomerSelect, FinishingsEditor, ItemsEditor, StatusBadge, TotalsBox, emptyItem, finsPayload, itemsPayload, statusLabel, useQuoteCalc, usePrintCatalog, type FinDraft, type ItemDraft } from './common.tsx';

export default function PrintOrders() {
  const nav = useNavigate();
  const can = useApp((s) => s.can);
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const [rush, setRush] = useState(false);
  const [overdue, setOverdue] = useState(false);
  const [offset, setOffset] = useState(0);
  const [creating, setCreating] = useState(false);
  const qs = `status=${status === 'all' ? '' : status}&q=${encodeURIComponent(q)}&rush=${rush ? 1 : 0}&overdue=${overdue ? 1 : 0}&limit=50&offset=${offset}`;
  const list = useQuery({ queryKey: ['print-orders', qs], queryFn: () => api.get<any>(`/print/orders?${qs}`), refetchInterval: 30_000 });

  return (
    <div>
      <PageHeader
        title={t('Đơn in')}
        actions={
          <>
            {can('reports.view') && (
              <Button variant="secondary" onClick={() => void download(`/print/orders-export?from=${monthStartIso()}&to=${todayIso()}&status=${status === 'all' || status === 'active' ? '' : status}`, 'don-in.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
                <Download size={16} /> {t('Xuất Excel tháng này')}
              </Button>
            )}
            {can('print.create') && (
              <Button data-tour="orders-new" onClick={() => setCreating(true)}>
                <Plus size={16} /> {t('Nhận đơn in')}
              </Button>
            )}
          </>
        }
      />
      <div data-tour="orders-filter" className="mb-3 flex flex-wrap items-center gap-3">
        <Select className="w-48" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}>
          <option value="active">{t('Đang xử lý')}</option>
          <option value="all">{t('Tất cả')}</option>
          {PRINT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </Select>
        <Input className="w-64" placeholder={t('Tìm số đơn, khách, SĐT, file…')} value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} />
        <Checkbox checked={rush} onChange={setRush} label={t('Chỉ đơn gấp')} />
        <Checkbox checked={overdue} onChange={setOverdue} label={t('Quá hẹn')} />
      </div>
      <div data-tour="orders-list">
      <Table
        rows={list.data?.rows ?? []}
        rowKey={(r: any) => r.id}
        onRow={(r: any) => nav(`/print-orders/${r.id}`)}
        columns={[
          {
            key: 'no',
            header: t('Số đơn'),
            primary: true,
            render: (r: any) => (
              <span className="font-mono text-xs">
                {r.orderNo} {r.rush && <Badge color="red">{t('Gấp')}</Badge>}
              </span>
            ),
          },
          { key: 'c', header: t('Khách hàng'), render: (r: any) => r.customerName ?? t('Khách lẻ') },
          { key: 's', header: t('Trạng thái'), render: (r: any) => <StatusBadge status={r.status} /> },
          { key: 'p', header: t('Đã in'), align: 'right', render: (r: any) => `${r.printedCopies}/${r.copies}` },
          { key: 'd', header: t('Hẹn trả'), render: (r: any) => <span className={r.overdue ? 'font-semibold text-red-600' : ''}>{dt(r.dueAt)}</span> },
          { key: 'a', header: t('Phụ trách'), render: (r: any) => r.assignedName ?? '' },
          { key: 't', header: t('Tổng tiền'), align: 'right', render: (r: any) => money(r.totalMinor) },
          { key: 'b', header: t('Còn lại'), align: 'right', render: (r: any) => <span className={r.balanceMinor > 0 ? 'text-amber-700' : ''}>{money(r.balanceMinor)}</span> },
        ]}
      />
      </div>
      <Pager total={list.data?.total ?? 0} limit={50} offset={offset} onChange={setOffset} />
      {creating && <NewOrderModal onClose={() => setCreating(false)} onCreated={(id) => nav(`/print-orders/${id}`)} />}
    </div>
  );
}

function NewOrderModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const cat = usePrintCatalog();
  const staff = useQuery({ queryKey: ['print-staff'], queryFn: () => api.get<any[]>('/print/staff') });
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [fins, setFins] = useState<FinDraft[]>([]);
  const [customer, setCustomer] = useState<any | null>(null);
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [rush, setRush] = useState(false);
  const [needsProof, setNeedsProof] = useState(true);
  const [due, setDue] = useState('');
  const [fileRef, setFileRef] = useState('');
  const [note, setNote] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [discount, setDiscount] = useState<number | null>(0);
  const [discountReason, setDiscountReason] = useState('');
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(newIdemKey());

  useEffect(() => {
    if (!items.length && !cat.loading && cat.rules.length) setItems([emptyItem(cat.rules, cat.machines)]);
  }, [cat.rules, cat.machines, cat.loading, items.length]);
  const calc = useQuoteCalc(items, fins, cat.rules, cat.fins, rush, discount ?? 0, cat.settings?.rushSurchargeBp ?? 0);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post<any>(
        '/print/orders',
        {
          customerId: customer?.id ?? null,
          contactName: contactName.trim() || null,
          contactPhone: contactPhone.trim() || null,
          items: itemsPayload(items),
          finishings: finsPayload(fins, calc),
          rush,
          needsProof,
          dueAt: due ? new Date(due).getTime() : null,
          fileRef: fileRef.trim() || null,
          note: note.trim() || null,
          assignedTo: assignedTo || null,
          discountMinor: discount ?? 0,
          discountReason: discountReason.trim() || null,
        },
        { headers: { 'Idempotency-Key': keyRef.current } },
      );
      toast(t('Đã nhận đơn {no}', { no: r.orderNo }));
      void qc.invalidateQueries({ queryKey: ['print-orders'] });
      onCreated(r.id);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const valid = items.length > 0 && items.every((i) => i.ruleId && i.pages && i.copies) && (!(discount ?? 0) || discountReason.trim()) && (customer || contactName.trim());
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={t('Nhận đơn in theo hẹn')}
      footer={
        <Button loading={busy} disabled={!valid} onClick={() => void save()}>
          {t('Lưu đơn ({amount})', { amount: money(calc.total) })}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label={t('Khách quen')}>
            <CustomerSelect value={customer} onChange={setCustomer} />
          </Field>
          <Field label={t('Người liên hệ')}>
            <Input value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </Field>
          <Field label={t('SĐT liên hệ')}>
            <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </Field>
          <Field label={t('Hẹn trả')}>
            <DateTime24 value={due} onChange={setDue} />
          </Field>
          <Field label={t('File nhận (tên / nơi nhận)')}>
            <Input value={fileRef} placeholder={t('vd. de-thi.pdf qua email')} onChange={(e) => setFileRef(e.target.value)} />
          </Field>
          <Field label={t('Phụ trách')}>
            <Select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
              <option value="">—</option>
              {(staff.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap gap-4">
          <Checkbox checked={needsProof} onChange={setNeedsProof} label={t('Cần khách duyệt mẫu trước khi in')} />
          <Checkbox checked={rush} onChange={setRush} label={t('Đơn gấp (phụ thu {pct}%)', { pct: (cat.settings?.rushSurchargeBp ?? 0) / 100 })} />
        </div>
        <ItemsEditor items={items} setItems={setItems} rules={cat.rules} machines={cat.machines} calc={calc} />
        <Card title={t('Gia công')}>
          <FinishingsEditor fins={fins} setFins={setFins} finishings={cat.fins} calc={calc} />
        </Card>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Field label={t('Ghi chú')}>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {can('sales.discount') && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('Giảm giá')}>
                  <MoneyInput value={discount} onChange={setDiscount} />
                </Field>
                <Field label={t('Lý do giảm')}>
                  <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
                </Field>
              </div>
            )}
          </div>
          <TotalsBox calc={calc} discount={discount ?? 0} rush={rush} />
        </div>
      </div>
    </Modal>
  );
}
