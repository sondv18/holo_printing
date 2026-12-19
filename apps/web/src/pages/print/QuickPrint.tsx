// SPDX-License-Identifier: GPL-3.0-or-later
// Quầy in nhanh: khách chờ lấy ngay. Chọn khổ / màu / mặt / giấy, nhập trang và bản, tính giá theo bậc, thu tiền một lần.
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, errMsg, newIdemKey } from '../../lib/api.ts';
import { money } from '../../lib/format.ts';
import { t } from '../../lib/i18n.ts';
import { printUrl } from '../../lib/print.ts';
import { toast, useApp } from '../../lib/store.ts';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, MoneyInput, PageHeader, Select } from '../../components/ui.tsx';
import { CustomerSelect, FinishingsEditor, ItemsEditor, TotalsBox, emptyItem, finsPayload, itemsPayload, useQuoteCalc, usePrintCatalog, type FinDraft, type ItemDraft } from './common.tsx';

export default function QuickPrint() {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const cat = usePrintCatalog();
  const shift = useQuery({ queryKey: ['shift-current'], queryFn: () => api.get<any>('/shifts/current') });
  const [items, setItems] = useState<ItemDraft[]>([]);
  const [fins, setFins] = useState<FinDraft[]>([]);
  const [customer, setCustomer] = useState<any | null>(null);
  const [discount, setDiscount] = useState<number | null>(0);
  const [discountReason, setDiscountReason] = useState('');
  const [method, setMethod] = useState<'cash' | 'bank_transfer' | 'card'>('cash');
  const [tendered, setTendered] = useState<number | null>(null);
  const [asDebt, setAsDebt] = useState(false);
  const [fileRef, setFileRef] = useState('');
  const [printSlip, setPrintSlip] = useState(localStorage.getItem('pr.printSlip') !== '0');
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(newIdemKey());

  useEffect(() => {
    if (!items.length && !cat.loading && cat.rules.length) setItems([emptyItem(cat.rules, cat.machines)]);
  }, [cat.rules, cat.machines, cat.loading, items.length]);

  const calc = useQuoteCalc(items, fins, cat.rules, cat.fins, false, discount ?? 0, cat.settings?.rushSurchargeBp ?? 0);
  const total = calc.total;
  const change = method === 'cash' && tendered !== null ? tendered - total : 0;

  const reset = () => {
    setItems([emptyItem(cat.rules, cat.machines)]);
    setFins([]);
    setCustomer(null);
    setDiscount(0);
    setDiscountReason('');
    setTendered(null);
    setAsDebt(false);
    setFileRef('');
    keyRef.current = newIdemKey();
  };

  const submit = async () => {
    setBusy(true);
    try {
      const r = await api.post<any>(
        '/print/quick',
        {
          customerId: customer?.id ?? null,
          items: itemsPayload(items, true),
          finishings: finsPayload(fins, calc),
          rush: false,
          needsProof: false,
          fileRef: fileRef.trim() || null,
          discountMinor: discount ?? 0,
          discountReason: discountReason.trim() || null,
          payments: asDebt || total === 0 ? [] : [{ method, amountMinor: total }],
          debtMinor: asDebt ? total : 0,
        },
        { headers: { 'Idempotency-Key': keyRef.current } },
      );
      toast(t('Đã thu {amount} · đơn {no}', { amount: money(r.totalMinor), no: r.orderNo }));
      localStorage.setItem('pr.printSlip', printSlip ? '1' : '0');
      if (printSlip) void printUrl(`/print/job/${r.id}`);
      void qc.invalidateQueries({ queryKey: ['shift-current'] });
      void qc.invalidateQueries({ queryKey: ['print-rules'] });
      reset();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  if (cat.loading) return <Loading />;
  if (!cat.rules.length)
    return (
      <div>
        <PageHeader title={t('Quầy in nhanh')} />
        <Alert kind="warn">
          {t('Chưa có bảng giá in.')}{' '}
          <Link className="font-semibold underline" to="/print-pricing">
            {t('Thiết lập bảng giá')}
          </Link>
        </Alert>
      </div>
    );

  const valid = items.every((i) => i.ruleId && i.pages && i.copies) && (!(discount ?? 0) || discountReason.trim()) && (!asDebt || customer);
  return (
    <div>
      <PageHeader title={t('Quầy in nhanh')}>{t('In / photocopy lấy ngay: tính giá theo bậc số trang, trừ giấy theo số tờ (kể cả tờ hỏng), thu tiền vào ca.')}</PageHeader>
      {!shift.data && !shift.isLoading && (
        <div className="mb-3">
          <Alert kind="warn">
            {t('Chưa mở ca.')}{' '}
            <Link className="font-semibold underline" to="/shifts">
              {t('Mở ca')}
            </Link>{' '}
            {t('trước khi thu tiền.')}
          </Alert>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div data-tour="quick-items">
          <Card title={t('Dòng in')}>
            <ItemsEditor items={items} setItems={setItems} rules={cat.rules} machines={cat.machines} calc={calc} showSpoiled />
          </Card>
          </div>
          <div data-tour="quick-finishings">
          <Card title={t('Gia công')}>
            <FinishingsEditor fins={fins} setFins={setFins} finishings={cat.fins} calc={calc} />
          </Card>
          </div>
        </div>
        <div className="space-y-4">
          <div data-tour="quick-customer">
          <Card title={t('Khách hàng')}>
            <CustomerSelect value={customer} onChange={setCustomer} />
            <Field label={t('File / nguồn tài liệu (không bắt buộc)')} className="mt-3">
              <Input value={fileRef} placeholder={t('vd. cv.pdf qua Zalo')} onChange={(e) => setFileRef(e.target.value)} />
            </Field>
          </Card>
          </div>
          <div data-tour="quick-pay">
          <Card title={t('Thanh toán')}>
            <TotalsBox calc={calc} discount={discount ?? 0} rush={false} />
            {can('sales.discount') && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Field label={t('Giảm giá')}>
                  <MoneyInput value={discount} onChange={setDiscount} />
                </Field>
                <Field label={t('Lý do giảm')}>
                  <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
                </Field>
              </div>
            )}
            <div className="mt-3 space-y-2">
              {can('debt.sell') && <Checkbox checked={asDebt} onChange={setAsDebt} label={t('Ghi nợ toàn bộ cho khách quen')} disabled={!customer} />}
              {!asDebt && (
                <>
                  <Field label={t('Hình thức')}>
                    <Select value={method} onChange={(e) => setMethod(e.target.value as any)}>
                      <option value="cash">{t('Tiền mặt')}</option>
                      <option value="bank_transfer">{t('Chuyển khoản')}</option>
                      <option value="card">{t('Thẻ')}</option>
                    </Select>
                  </Field>
                  {method === 'cash' && (
                    <Field label={t('Khách đưa')}>
                      <MoneyInput value={tendered} onChange={setTendered} />
                    </Field>
                  )}
                  {method === 'cash' && tendered !== null && (
                    <div className={change < 0 ? 'text-sm font-semibold text-red-600' : 'text-sm font-semibold text-emerald-700'}>
                      {change < 0 ? t('Còn thiếu {amount}', { amount: money(-change) }) : t('Tiền thối {amount}', { amount: money(change) })}
                    </div>
                  )}
                </>
              )}
              <Checkbox checked={printSlip} onChange={setPrintSlip} label={t('In hóa đơn')} />
            </div>
            <Button className="mt-4 w-full" size="lg" loading={busy} disabled={!valid || !shift.data || (method === 'cash' && !asDebt && tendered !== null && change < 0)} onClick={() => void submit()}>
              {asDebt ? t('Ghi nợ {amount}', { amount: money(total) }) : t('Thu {amount}', { amount: money(total) })}
            </Button>
          </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
