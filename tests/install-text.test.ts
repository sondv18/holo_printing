// SPDX-License-Identifier: GPL-3.0-or-later
// Hộp thoại gỡ cài nói đúng dữ liệu của tiệm in (không chỉ "dữ liệu bán hàng" của khuôn HOLO POS).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('bộ cài', () => {
  it('hỏi xóa dữ liệu đơn in khi gỡ cài', () => {
    const nsi = fs.readFileSync(new URL('../installer/PrintingHoloAI.nsi', import.meta.url), 'utf8');
    expect(nsi).toMatch(/Xóa luôn DỮ LIỆU \(đơn in/);
    expect(nsi).not.toMatch(/DỮ LIỆU bán hàng và/);
  });
});
