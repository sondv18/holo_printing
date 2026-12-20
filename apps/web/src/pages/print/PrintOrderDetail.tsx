// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn in: theo dõi in → gia công → xong → giao; duyệt mẫu; ghi sản lượng / in lại / tờ hỏng;
// chỉnh số lượng có xác nhận; cọc, thu tiền, ghi nợ; giao từng phần; hủy có lý do; xóa file khách.
import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import { PRINT_TRANSITIONS, type PrintStatus } from '@printing/shared';
import { api, errMsg, newIdemKey } from '../../lib/api.ts';
import { dt, methodLabel, money } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { printUrl } from '../../lib/print.ts';
import { toast, useApp } from '../../lib/store.ts';
import { confirmDialog } from '../../components/dialogs.tsx';
import { Alert, Badge, Button, Card, Field, Input, Loading, Modal, MoneyInput, PageHeader, Select, Table } from '../../components/ui.tsx';
import { DateTime24 } from '../../components/DateTime24.tsx';
import { StatusBadge, colorLabel, sidesLabel, sizeLabel, statusLabel, usePrintCatalog } from './common.tsx';

type Dlg =
  | { kind: 'run'; itemId: string; reprint?: boolean }
  | { kind: 'adjust'; item: any }
  | { kind: 'pay'; pay: 'deposit' | 'payment' }
  | { kind: 'debt' }
  | { kind: 'deliver' }
  | { kind: 'proof' }
  | { kind: 'cancel' }
  | { kind: 'edit' }
  | null;

export default function PrintOrderDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['print-order', id], queryFn: () => api.get<any>(`/print/orders/${id}`) });
  const [dlg, setDlg] = useState<Dlg>(null);
  const o = q.data;
  const refresh = (d?: any) => {
    if (d) qc.setQueryData(['print-order', id], d);
    void qc.invalidateQueries({ queryKey: ['print-orders'] });
    void qc.invalidateQueries({ queryKey: ['shift-current'] });
  };
  const act = async (fn: () => Promise<any>, ok: string) => {
    try {
      const d = await fn();
      refresh(d);
      toast(ok);
      setDlg(null);
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  if (q.isLoading || !o) return <Loading />;
  const closed = o.status === 'delivered' || o.status === 'cancelled';
  const next: PrintStatus[] = (PRINT_TRANSITIONS[o.status as PrintStatus] ?? []).filter((s) => !(s === 'queued' && o.needsProof && !o.proofApprovedAt));

  return (
    <div>
      <PageHeader
        title={t('Đơn in {no}', { no: o.orderNo })}
        actions={
          <>
            <Link to="/print-orders">
              <Button variant="secondary">
                <ArrowLeft size={16} /> {t('Danh sách')}
              </Button>
            </Link>
            <Button variant="secondary" onClick={() => void printUrl(`/print/job/${o.id}`)}>
              <Printer size={16} /> {o.kind === 'walkin' ? t('In hóa đơn') : t('In phiếu hẹn')}
            </Button>
          </>
        }
      >
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={o.status} />
          {o.rush && <Badge color="red">{t('Gấp')}</Badge>}
          <span>{o.kind === 'walkin' ? t('In lấy ngay') : t('In theo hẹn')}</span>
          <span>· {t('nhận lúc {time} bởi {name}', { time: dt(o.createdAt), name: o.createdName })}</span>
        </span>
      </PageHeader>

      {o.status === 'cancelled' && (
        <div className="mb-3">
          <Alert kind="error">{t('Đã hủy lúc {time}: {reason}', { time: dt(o.cancelledAt), reason: o.cancelReason })}</Alert>
        </div>
      )}

      {!closed && (
        <div data-tour="order-actions" className="mb-4 flex flex-wrap gap-2">
          {o.needsProof && !o.proofApprovedAt && ['received', 'proofing'].includes(o.status) && can('print.create') && <Button onClick={() => setDlg({ kind: 'proof' })}>{t('Khách đã duyệt mẫu')}</Button>}
          {can('print.produce') &&
            next.map((s) => (
              <Button key={s} variant={s === 'done' ? 'primary' : 'secondary'} onClick={() => void act(() => api.post(`/print/orders/${o.id}/status`, { status: s }), t('Đã chuyển sang {s}', { s: statusLabel(s) }))}>
                → {statusLabel(s)}
              </Button>
            ))}
          {can('print.create') && ['printing', 'finishing', 'done'].includes(o.status) && (
            <Button variant="secondary" onClick={() => setDlg({ kind: 'deliver' })}>
              {t('Giao hàng')}
            </Button>
          )}
          {can('print.create') && (
            <Button variant="secondary" onClick={() => setDlg({ kind: 'edit' })}>
              {t('Sửa hẹn / phụ trách')}
            </Button>
          )}
          {can('print.create') && (
            <Button variant="danger" onClick={() => setDlg({ kind: 'cancel' })}>
              {t('Hủy đơn')}
            </Button>
          )}
        </div>
      )}
      {o.status === 'delivered' && can('print.create') && (
        <div className="mb-4">
          <Button variant="danger" size="sm" onClick={() => setDlg({ kind: 'cancel' })}>
            {t('Hủy đơn đã giao (hoàn tiền)')}
          </Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div data-tour="order-items">
          <Card title={t('Dòng in')}>
            <Table
              rows={o.items}
              rowKey={(r: any) => r.id}
              columns={[
                {
                  key: 'd',
                  header: t('Nội dung'),
                  primary: true,
                  render: (r: any) => (
                    <div>
                      <div className="font-medium">{r.description || r.ruleName}</div>
                      <div className="text-xs text-slate-500">
                        {sizeLabel(r.paperSize)} · {colorLabel(r.colorMode)} · {sidesLabel(r.sides)} · {r.paperName}
                        {r.machineName && ` · ${r.machineName}`}
                      </div>
                    </div>
                  ),
                },
                { key: 'q', header: t('Trang × bản'), align: 'right', render: (r: any) => `${r.pages} × ${r.copies}` },
                { key: 's', header: t('Tờ'), align: 'right', render: (r: any) => r.sheets },
                { key: 'u', header: t('Đơn giá'), align: 'right', render: (r: any) => money(r.unitPriceMinor) },
                { key: 'a', header: t('Thành tiền'), align: 'right', render: (r: any) => money(r.amountMinor) },
                { key: 'p', header: t('Đã in / giao'), align: 'right', render: (r: any) => `${r.printedCopies} / ${r.deliveredCopies}` },
                {
                  key: 'x',
                  header: '',
                  render: (r: any) => (
                    <div className="flex flex-wrap justify-end gap-1">
                      {can('print.produce') && ['queued', 'printing', 'finishing'].includes(o.status) && r.printedCopies < r.copies && (
                        <Button size="sm" onClick={() => setDlg({ kind: 'run', itemId: r.id })}>
                          {t('Ghi in')}
                        </Button>
                      )}
                      {can('print.produce') && ['printing', 'finishing', 'done'].includes(o.status) && (
                        <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: 'run', itemId: r.id, reprint: true })}>
                          {t('In lại')}
                        </Button>
                      )}
                      {can('print.create') && !['done', 'delivered', 'cancelled'].includes(o.status) && (
                        <Button size="sm" variant="ghost" onClick={() => setDlg({ kind: 'adjust', item: r })}>
                          {t('Chỉnh SL')}
                        </Button>
                      )}
                    </div>
                  ),
                },
              ]}
            />
            {o.finishings.length > 0 && (
              <div className="mt-3 space-y-1 text-sm">
                <div className="font-semibold">{t('Gia công')}</div>
                {o.finishings.map((f: any) => (
                  <div key={f.id} className="flex justify-between">
                    <span>
                      {f.name} × {f.qty} {f.note && <span className="text-slate-500">({f.note})</span>}
                    </span>
                    <span className="tabular">{money(f.amountMinor)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
          </div>

          <Card title={t('Sản lượng đã ghi')}>
            <Table
              rows={o.runs}
              rowKey={(r: any) => r.id}
              empty={t('Chưa ghi lần in nào')}
              columns={[
                { key: 't', header: t('Lúc'), render: (r: any) => dt(r.createdAt) },
                { key: 'k', header: t('Loại'), render: (r: any) => (r.kind === 'reprint' ? <Badge color="amber">{t('In lại')}</Badge> : t('In')) },
                { key: 'm', header: t('Máy'), render: (r: any) => r.machineName ?? '—' },
                { key: 'c', header: t('Bản'), align: 'right', render: (r: any) => r.copies },
                { key: 'g', header: t('Tờ đạt / hỏng'), align: 'right', render: (r: any) => `${r.goodSheets} / ${r.spoiledSheets}` },
                { key: 'i', header: t('Mặt in'), align: 'right', render: (r: any) => r.impressions },
                { key: 'cost', header: t('Giấy + mực'), align: 'right', render: (r: any) => money(r.paperCostMinor + r.inkCostMinor) },
                { key: 'u', header: t('Người ghi'), render: (r: any) => `${r.createdName}${r.reason ? ' · ' + r.reason : ''}` },
              ]}
            />
          </Card>

          <Card title={t('Lịch sử')}>
            <ul className="space-y-1 text-sm">
              {o.events.map((e: any, i: number) => (
                <li key={i}>
                  <span className="text-slate-500">{dt(e.at)}</span> · {e.from ? `${statusLabel(e.from)} → ` : ''}
                  {statusLabel(e.to)} · {e.actorName}
                  {e.note && <span className="text-slate-600"> · {e.note}</span>}
                </li>
              ))}
              {o.deliveries.map((d: any) => (
                <li key={d.id}>
                  <span className="text-slate-500">{dt(d.createdAt)}</span> · {t('Giao {n} bản', { n: d.items.reduce((a: number, x: any) => a + x.copies, 0) })}
                  {d.receiverName && ` · ${t('người nhận {name}', { name: d.receiverName })}`} · {d.createdName}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title={t('Thông tin')}>
            <Info label={t('Khách hàng')} v={o.customer ? `${o.customer.name}${o.customer.phone ? ' · ' + o.customer.phone : ''}` : t('Khách lẻ')} />
            {(o.contactName || o.contactPhone) && <Info label={t('Liên hệ')} v={[o.contactName, o.contactPhone].filter(Boolean).join(' · ')} />}
            <Info label={t('Hẹn trả')} v={dt(o.dueAt)} />
            <Info label={t('Phụ trách')} v={o.assignedName ?? '—'} />
            <Info label={t('Duyệt mẫu')} v={!o.needsProof ? t('Không cần') : o.proofApprovedAt ? t('{name} lúc {time}', { name: o.proofApprovedByName, time: dt(o.proofApprovedAt) }) : t('Chưa duyệt')} />
            <Info
              label={t('File khách')}
              v={
                o.fileRef ? (
                  <span>
                    {o.fileRef}
                    {o.filePurgedAt ? (
                      <Badge color="green">{t('Đã xóa {time}', { time: dt(o.filePurgedAt) })}</Badge>
                    ) : o.filePurgeDueAt ? (
                      <span className="block text-xs text-slate-500">{t('Xóa trước {time}', { time: dt(o.filePurgeDueAt) })}</span>
                    ) : null}
                  </span>
                ) : (
                  '—'
                )
              }
            />
            {o.fileRef && !o.filePurgedAt && can('print.create') && (
              <Button
                size="sm"
                variant="secondary"
                className="mt-2"
                onClick={async () => {
                  if (await confirmDialog(t('Xác nhận đã xóa file khách'), t('Ghi nhận đã xóa file {file} khỏi máy tính / email / Zalo của tiệm.', { file: o.fileRef }))) {
                    void act(() => api.post(`/print/orders/${o.id}/file-purged`), t('Đã ghi nhận xóa file'));
                  }
                }}
              >
                {t('Đã xóa file khách')}
              </Button>
            )}
            {o.note && <Info label={t('Ghi chú')} v={o.note} />}
          </Card>

          <div data-tour="order-money">
          <Card title={t('Tiền')}>
            <Money l={t('Tiền in')} v={o.printSubtotalMinor} />
            <Money l={t('Gia công')} v={o.finishingSubtotalMinor} />
            {o.rushSurchargeMinor > 0 && <Money l={t('Phụ thu gấp')} v={o.rushSurchargeMinor} />}
            {o.discountMinor > 0 && <Money l={t('Giảm giá ({reason})', { reason: o.discountReason ?? '' })} v={-o.discountMinor} />}
            <Money l={t('Tổng cộng')} v={o.totalMinor} b />
            <Money l={t('Đã thu')} v={o.paidMinor} />
            {o.debtMinor > 0 && <Money l={t('Ghi nợ')} v={o.debtMinor} />}
            <Money l={t('Còn phải trả')} v={o.balanceMinor} b />
            {can('reports.view') && <Money l={t('Chi phí giấy, mực, gia công')} v={o.costMinor} />}
            {o.payments.length > 0 && (
              <ul className="mt-2 space-y-0.5 border-t border-slate-100 pt-2 text-xs text-slate-600">
                {o.payments.map((p: any) => (
                  <li key={p.id} className="flex justify-between">
                    <span>
                      {dt(p.createdAt)} · {p.kind === 'deposit' ? t('Đặt cọc') : p.kind === 'refund' ? t('Hoàn tiền') : t('Thu tiền')} · {methodLabel(p.method)}
                    </span>
                    <span className="tabular">{money(p.amountMinor)}</span>
                  </li>
                ))}
              </ul>
            )}
            {o.status !== 'cancelled' && o.balanceMinor > 0 && can('print.create') && (
              <div className="mt-3 flex flex-wrap gap-2">
                {o.status !== 'delivered' && o.paidMinor === 0 && (
                  <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: 'pay', pay: 'deposit' })}>
                    {t('Thu cọc')}
                  </Button>
                )}
                <Button size="sm" onClick={() => setDlg({ kind: 'pay', pay: 'payment' })}>
                  {t('Thu tiền')}
                </Button>
                {o.customer && can('debt.sell') && (
                  <Button size="sm" variant="secondary" onClick={() => setDlg({ kind: 'debt' })}>
                    {t('Ghi nợ')}
                  </Button>
                )}
              </div>
            )}
          </Card>
          </div>
        </div>
      </div>

      {dlg?.kind === 'run' && <RunDialog o={o} itemId={dlg.itemId} reprint={!!dlg.reprint} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
      {dlg?.kind === 'adjust' && <AdjustDialog o={o} item={dlg.item} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
      {dlg?.kind === 'pay' && <PayDialog o={o} kind={dlg.pay} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
      {dlg?.kind === 'debt' && <DebtDialog o={o} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
      {dlg?.kind === 'deliver' && <DeliverDialog o={o} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
      {dlg?.kind === 'proof' && <TextDialog title={t('Khách duyệt mẫu')} label={t('Tên người duyệt')} onClose={() => setDlg(null)} onOk={(v) => act(() => api.post(`/print/orders/${o.id}/proof`, { approvedByName: v }), t('Đã ghi nhận duyệt mẫu'))} />}
      {dlg?.kind === 'cancel' && (
        <TextDialog
          title={t('Hủy đơn {no}', { no: o.orderNo })}
          label={t('Lý do hủy')}
          hint={o.paidMinor > 0 ? t('Sẽ lập phiếu hoàn {amount} trong ca đang mở. Giấy đã in không hoàn kho.', { amount: money(o.paidMinor) }) : t('Giấy đã in không hoàn kho.')}
          danger
          onClose={() => setDlg(null)}
          onOk={(v) => act(() => api.post(`/print/orders/${o.id}/cancel`, { reason: v }), t('Đã hủy đơn'))}
        />
      )}
      {dlg?.kind === 'edit' && <EditDialog o={o} onClose={() => setDlg(null)} onDone={(d) => refresh(d)} />}
    </div>
  );
}

function Info({ label, v }: { label: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className="text-right">{v}</span>
    </div>
  );
}
function Money({ l, v, b }: { l: string; v: number; b?: boolean }) {
  return (
    <div className={b ? 'flex justify-between py-0.5 font-semibold' : 'flex justify-between py-0.5 text-sm text-slate-600'}>
      <span>{l}</span>
      <span className="tabular">{money(v)}</span>
    </div>
  );
}

function useSubmit(onDone: (d: any) => void, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try {
      const d = await fn();
      onDone(d);
      toast(ok);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function RunDialog({ o, itemId, reprint, onClose, onDone }: { o: any; itemId: string; reprint: boolean; onClose: () => void; onDone: (d: any) => void }) {
  const it = o.items.find((x: any) => x.id === itemId);
  const cat = usePrintCatalog();
  const [copies, setCopies] = useState<number>(reprint ? 1 : it.copies - it.printedCopies);
  const [spoiled, setSpoiled] = useState(0);
  const [machineId, setMachineId] = useState<string>(it.machineId ?? cat.machines.find((m) => it.colorMode !== 'color' || m.colorCapable)?.id ?? '');
  const [reason, setReason] = useState('');
  const { busy, run } = useSubmit(onDone, onClose);
  const sheets = Math.ceil(it.pages / it.sides) * copies + spoiled;
  return (
    <Modal
      open
      onClose={onClose}
      title={reprint ? t('In lại (hao hụt)') : t('Ghi sản lượng in')}
      footer={
        <Button
          loading={busy}
          disabled={(reprint && !reason.trim()) || (copies === 0 && spoiled === 0)}
          onClick={() =>
            void run(
              () => api.post(`/print/orders/${o.id}/runs`, { itemId, machineId: machineId || null, kind: reprint ? 'reprint' : 'print', copies, spoiledSheets: spoiled, reason: reason.trim() || null }),
              t('Đã ghi sản lượng'),
            )
          }
        >
          {t('Ghi nhận')}
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="text-sm text-slate-600">
          {it.description || it.ruleName} · {t('{pages} trang, đã in {printed}/{copies} bản', { pages: it.pages, printed: it.printedCopies, copies: it.copies })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={reprint ? t('Số bản in lại') : t('Số bản in đạt')}>
            <Input type="number" min={0} max={reprint ? undefined : it.copies - it.printedCopies} value={copies} onChange={(e) => setCopies(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
          </Field>
          <Field label={t('Tờ hỏng (kẹt giấy, lem…)')}>
            <Input type="number" min={0} value={spoiled} onChange={(e) => setSpoiled(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
          </Field>
        </div>
        <Field label={t('Máy')}>
          <Select value={machineId} onChange={(e) => setMachineId(e.target.value)}>
            <option value="">—</option>
            {cat.machines
              .filter((m) => it.colorMode !== 'color' || m.colorCapable)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={reprint ? t('Lý do in lại *') : t('Ghi chú')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="text-sm text-slate-600">{t('Sẽ trừ {n} tờ {paper} khỏi kho.', { n: sheets, paper: it.paperName })}</div>
      </div>
    </Modal>
  );
}

function AdjustDialog({ o, item, onClose, onDone }: { o: any; item: any; onClose: () => void; onDone: (d: any) => void }) {
  const [pages, setPages] = useState<number>(item.pages);
  const [copies, setCopies] = useState<number>(item.copies);
  const [reason, setReason] = useState('');
  const { busy, run } = useSubmit(onDone, onClose);
  const needApprove = !['received', 'proofing'].includes(o.status);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Chỉnh số lượng')}
      footer={
        <Button loading={busy} disabled={reason.trim().length < 3} onClick={() => void run(() => api.post(`/print/orders/${o.id}/items/${item.id}/adjust`, { pages, copies, reason }), t('Đã chỉnh số lượng'))}>
          {t('Lưu')}
        </Button>
      }
    >
      <div className="space-y-3">
        {needApprove && <Alert kind="warn">{t('Đơn đã duyệt / đang in: cần quản lý xác nhận bằng PIN.')}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Số trang')}>
            <Input type="number" min={1} value={pages} disabled={item.printedCopies > 0} onChange={(e) => setPages(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
          </Field>
          <Field label={t('Số bản')}>
            <Input type="number" min={Math.max(1, item.printedCopies)} value={copies} onChange={(e) => setCopies(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
          </Field>
        </div>
        <Field label={t('Lý do *')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function PayDialog({ o, kind, onClose, onDone }: { o: any; kind: 'deposit' | 'payment'; onClose: () => void; onDone: (d: any) => void }) {
  const [amount, setAmount] = useState<number | null>(kind === 'deposit' ? Math.round(o.balanceMinor / 2 / 1000) * 1000 : o.balanceMinor);
  const [method, setMethod] = useState('cash');
  const [key] = useState(newIdemKey());
  const { busy, run } = useSubmit(onDone, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title={kind === 'deposit' ? t('Thu cọc') : t('Thu tiền')}
      footer={
        <Button
          loading={busy}
          disabled={!amount || amount > o.balanceMinor}
          onClick={() => void run(() => api.post(`/print/orders/${o.id}/payments`, { kind, method, amountMinor: amount }, { headers: { 'Idempotency-Key': key } }), t('Đã thu {amount}', { amount: money(amount) }))}
        >
          {t('Thu {amount}', { amount: money(amount ?? 0) })}
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="text-sm text-slate-600">{t('Còn phải trả {amount}', { amount: money(o.balanceMinor) })}</div>
        <Field label={t('Số tiền')}>
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label={t('Hình thức')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash">{t('Tiền mặt')}</option>
            <option value="bank_transfer">{t('Chuyển khoản')}</option>
            <option value="card">{t('Thẻ')}</option>
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

function DebtDialog({ o, onClose, onDone }: { o: any; onClose: () => void; onDone: (d: any) => void }) {
  const [amount, setAmount] = useState<number | null>(o.balanceMinor);
  const { busy, run } = useSubmit(onDone, onClose);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Ghi nợ cho {name}', { name: o.customer.name })}
      footer={
        <Button loading={busy} disabled={!amount || amount > o.balanceMinor} onClick={() => void run(() => api.post(`/print/orders/${o.id}/debt`, { amountMinor: amount }), t('Đã ghi nợ'))}>
          {t('Ghi nợ {amount}', { amount: money(amount ?? 0) })}
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        <div>
          {t('Nợ hiện tại {amount}', { amount: money(o.customer.debtBalanceMinor) })}
          {o.customer.creditLimitMinor !== null && ` · ${t('hạn mức {amount}', { amount: money(o.customer.creditLimitMinor) })}`}
        </div>
        <Field label={t('Số tiền ghi nợ')}>
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}

function DeliverDialog({ o, onClose, onDone }: { o: any; onClose: () => void; onDone: (d: any) => void }) {
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(o.items.map((i: any) => [i.id, i.printedCopies - i.deliveredCopies])));
  const [receiver, setReceiver] = useState('');
  const { busy, run } = useSubmit(onDone, onClose);
  const items = o.items.filter((i: any) => (qty[i.id] ?? 0) > 0).map((i: any) => ({ itemId: i.id, copies: qty[i.id] }));
  const final = o.items.every((i: any) => i.deliveredCopies + (qty[i.id] ?? 0) >= i.copies);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Giao hàng')}
      footer={
        <Button loading={busy} disabled={!items.length} onClick={() => void run(() => api.post(`/print/orders/${o.id}/deliveries`, { items, receiverName: receiver.trim() || null }), t('Đã ghi nhận giao'))}>
          {final ? t('Giao đủ') : t('Giao một phần')}
        </Button>
      }
    >
      <div className="space-y-3">
        {final && o.balanceMinor > 0 && <Alert kind="warn">{t('Lần giao cuối: cần thu đủ {amount} hoặc ghi nợ trước.', { amount: money(o.balanceMinor) })}</Alert>}
        {o.items.map((i: any) => (
          <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
            <span>
              {i.description || i.ruleName}
              <span className="block text-xs text-slate-500">{t('Đã in {p}, đã giao {d} / {c} bản', { p: i.printedCopies, d: i.deliveredCopies, c: i.copies })}</span>
            </span>
            <Input
              type="number"
              className="w-24"
              min={0}
              max={i.printedCopies - i.deliveredCopies}
              value={qty[i.id] ?? 0}
              onChange={(e) => setQty({ ...qty, [i.id]: Math.max(0, Math.min(i.printedCopies - i.deliveredCopies, Math.floor(Number(e.target.value) || 0))) })}
            />
          </div>
        ))}
        <Field label={t('Người nhận')}>
          <Input value={receiver} onChange={(e) => setReceiver(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function EditDialog({ o, onClose, onDone }: { o: any; onClose: () => void; onDone: (d: any) => void }) {
  const staff = useQuery({ queryKey: ['print-staff'], queryFn: () => api.get<any[]>('/print/staff') });
  const toLocal = (ms: number | null) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  const [due, setDue] = useState(toLocal(o.dueAt));
  const [assignedTo, setAssignedTo] = useState(o.assignedTo ?? '');
  const [rush, setRush] = useState<boolean>(o.rush);
  const [fileRef, setFileRef] = useState(o.fileRef ?? '');
  const [note, setNote] = useState(o.note ?? '');
  const { busy, run } = useSubmit(onDone, onClose);
  const canRush = ['received', 'proofing', 'queued'].includes(o.status);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Sửa thông tin đơn')}
      footer={
        <Button
          loading={busy}
          onClick={() =>
            void run(
              () =>
                api.patch(`/print/orders/${o.id}`, {
                  dueAt: due ? new Date(due).getTime() : null,
                  assignedTo: assignedTo || null,
                  fileRef: fileRef.trim() || null,
                  note: note.trim() || null,
                  ...(canRush ? { rush } : {}),
                }),
              t('Đã lưu'),
            )
          }
        >
          {t('Lưu')}
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label={t('Hẹn trả')}>
          <DateTime24 value={due} onChange={setDue} />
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
        <Field label={t('File khách')}>
          <Input value={fileRef} onChange={(e) => setFileRef(e.target.value)} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {canRush && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={rush} onChange={(e) => setRush(e.target.checked)} /> {t('Đơn gấp')}
          </label>
        )}
      </div>
    </Modal>
  );
}

function TextDialog({ title, label, hint, danger, onClose, onOk }: { title: string; label: string; hint?: string; danger?: boolean; onClose: () => void; onOk: (v: string) => Promise<void> }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={busy}
          disabled={v.trim().length < (danger ? 3 : 1)}
          onClick={async () => {
            setBusy(true);
            await onOk(v.trim());
            setBusy(false);
          }}
        >
          {t('Xác nhận')}
        </Button>
      }
    >
      <div className="space-y-3">
        {hint && <Alert kind="warn">{hint}</Alert>}
        <Field label={label}>
          <Input autoFocus value={v} onChange={(e) => setV(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
