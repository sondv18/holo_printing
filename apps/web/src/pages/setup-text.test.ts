// SPDX-License-Identifier: GPL-3.0-or-later
// Màn Cài đặt ban đầu không còn ví dụ "Tạp hóa" sót từ khuôn HOLO POS; câu ví dụ có bản dịch tiếng Anh.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../../../../packages/shared/src/i18n/en/common.ts';

const src = fs.readFileSync(new URL('./Setup.tsx', import.meta.url), 'utf8');

describe('màn Cài đặt ban đầu', () => {
  it('ví dụ tên cửa hàng đúng ngành in ấn', () => {
    expect(src).not.toMatch(/Tạp hóa/);
    expect(src).toContain("t('VD: In ấn Minh Anh')");
  });
  it('ví dụ có bản dịch tiếng Anh', () => {
    expect((en as Record<string, string>)['VD: In ấn Minh Anh']).toBe('e.g. Minh Anh Printing');
  });
});
