// SPDX-License-Identifier: GPL-3.0-or-later
// Tiền / số lượng bằng 0 không được hiện "-0 ₫" / "-0" (vd. -giảm giá khi giảm giá = 0, làm tròn số âm nhỏ).
import { describe, expect, it } from 'vitest';
import { formatMoney, formatNumber, formatQty } from '@printing/shared';

const strip = (s: string) => s.replace(/\s/g, ' ');

describe('định dạng không có "-0"', () => {
  it('tiền', () => {
    expect(strip(formatMoney(-0))).toBe('0 ₫');
    expect(strip(formatMoney(-0.4))).toBe('0 ₫');
    expect(strip(formatMoney(-1500))).toMatch(/^-1\.500 ₫$/);
  });
  it('số và số lượng', () => {
    expect(formatNumber(-0)).toBe('0');
    expect(formatQty(-0)).toBe('0');
    expect(formatQty(-0.4)).toBe('0');
    expect(formatQty(-1500)).toBe('-1,5');
  });
});
