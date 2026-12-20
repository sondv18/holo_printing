// SPDX-License-Identifier: GPL-3.0-or-later
// Không sót chữ của khuôn tạp hóa (nước ngọt, lon, lốc, thùng, dây điện) trong đơn vị mặc định, file mẫu nhập và giao diện.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const LEFTOVER = /Nước ngọt|Cola|\bLon\b|Lốc|Thùng|Dây điện|Điện nước|Đồ uống|Beverages|\bCans?\b/;

describe('chữ ngành khác sót từ khuôn tạp hóa', () => {
  for (const f of ['apps/server/src/application/auth.ts', 'apps/server/src/application/io.ts', 'apps/web/src/pages/Products.tsx', 'packages/shared/src/i18n/en/catalog.ts', 'packages/shared/src/i18n/en/server.ts']) {
    it(f, () => {
      expect(read(f).match(LEFTOVER)?.[0] ?? null).toBeNull();
    });
  }
});
