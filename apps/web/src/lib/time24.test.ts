// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { HOUR_OPTIONS, joinHHMM, joinLocalDateTime, minuteOptions, splitHHMM, splitLocalDateTime } from './time24.ts';

describe('Ô ngày + giờ 24h (hẹn trả đơn in)', () => {
  it('đủ 24 giờ 00..23, không có SA / CH', () => {
    expect(HOUR_OPTIONS).toHaveLength(24);
    expect(HOUR_OPTIONS[23]).toBe('23');
  });
  it('tách và ghép giờ, phút', () => {
    expect(splitHHMM('18:30')).toEqual({ h: 18, m: 30 });
    expect(joinHHMM(7, 5)).toBe('07:05');
    expect(minuteOptions(5, 33)).toContain('33');
  });
  it('tách và ghép ngày giờ kiểu datetime-local', () => {
    expect(splitLocalDateTime('2026-12-21T09:05')).toEqual({ date: '2026-12-21', time: '09:05' });
    expect(splitLocalDateTime('')).toEqual({ date: '', time: '17:00' });
    expect(joinLocalDateTime('2026-12-21', '17:30')).toBe('2026-12-21T17:30');
    expect(joinLocalDateTime('', '17:30')).toBe('');
  });
  it('không còn ô datetime-local trong giao diện', () => {
    for (const f of ['../pages/print/PrintOrders.tsx', '../pages/print/PrintOrderDetail.tsx']) {
      expect(fs.readFileSync(new URL(f, import.meta.url), 'utf8')).not.toContain('datetime-local');
    }
  });
});
