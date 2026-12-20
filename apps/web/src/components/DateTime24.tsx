// SPDX-License-Identifier: GPL-3.0-or-later
// Ô ngày + giờ 24h thay <input type="datetime-local"> (trình duyệt tiếng Việt vẽ kiểu 12 giờ "SA/CH").
import { t } from '../lib/i18n.ts';
import { HOUR_OPTIONS, joinHHMM, joinLocalDateTime, minuteOptions, splitHHMM, splitLocalDateTime } from '../lib/time24.ts';
import { Input } from './ui.tsx';

const SEL = 'h-10 min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 tabular-nums text-sm focus:border-brand-500 focus:outline-none';

/** value/onChange dạng "YYYY-MM-DDTHH:MM" (giờ máy), rỗng = chưa hẹn. */
export function DateTime24({ value, onChange, step = 5 }: { value: string; onChange: (v: string) => void; step?: number }) {
  const { date, time } = splitLocalDateTime(value);
  const { h, m } = splitHHMM(time);
  const setTime = (v: string) => onChange(joinLocalDateTime(date, v));
  return (
    <div className="flex items-center gap-2">
      <Input type="date" className="w-44" value={date} onChange={(e) => onChange(joinLocalDateTime(e.target.value, time))} />
      <div className="flex w-36 items-center gap-1">
        <select aria-label={t('Giờ')} className={SEL} disabled={!date} value={HOUR_OPTIONS[h]} onChange={(e) => setTime(joinHHMM(Number(e.target.value), m))}>
          {HOUR_OPTIONS.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <span className="text-slate-500">:</span>
        <select aria-label={t('Phút')} className={SEL} disabled={!date} value={String(m).padStart(2, '0')} onChange={(e) => setTime(joinHHMM(h, Number(e.target.value)))}>
          {minuteOptions(step, m).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
