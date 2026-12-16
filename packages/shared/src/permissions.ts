// SPDX-License-Identifier: GPL-3.0-or-later

export const PERMISSIONS = [
  'products.read',
  'products.write',
  'products.price_override',
  'inventory.read',
  'inventory.receive',
  'inventory.count',
  'inventory.adjust',
  'sales.create',
  'sales.discount',
  'sales.void',
  'sales.view_all',
  'customers.read',
  'customers.write',
  'debt.sell',
  'debt.collect',
  'debt.override_limit',
  'shifts.open_close',
  'shifts.view_all',
  'labels.print',
  'reports.view',
  'users.manage',
  'settings.manage',
  'backup.create',
  'backup.restore',
  'print.create',
  'print.produce',
  'print.adjust',
  'print.pricing',
  'print.counter',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type RoleCode = 'admin' | 'manager' | 'cashier' | 'operator';

export const ROLE_NAMES: Record<RoleCode, string> = {
  admin: 'Quản trị',
  manager: 'Quản lý',
  cashier: 'Thu ngân',
  operator: 'Thợ in',
};

const MANAGER_DENY: Permission[] = ['users.manage', 'backup.restore', 'settings.manage'];

export const ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  admin: [...PERMISSIONS],
  manager: PERMISSIONS.filter((p) => !MANAGER_DENY.includes(p)),
  cashier: [
    'products.read',
    'inventory.read',
    'sales.create',
    'sales.discount',
    'customers.read',
    'customers.write',
    'debt.sell',
    'debt.collect',
    'shifts.open_close',
    'labels.print',
    'print.create',
    'print.produce',
    'print.counter',
  ],
  operator: ['products.read', 'inventory.read', 'customers.read', 'shifts.open_close', 'print.produce', 'print.counter'],
};

export const PERMISSION_LABELS: Partial<Record<Permission, string>> = {
  'products.price_override': 'Sửa giá bán',
  'sales.discount': 'Giảm giá',
  'sales.void': 'Hủy đơn',
  'debt.override_limit': 'Bán nợ vượt hạn mức',
  'inventory.adjust': 'Điều chỉnh kho',
  'users.manage': 'Quản lý tài khoản',
  'print.adjust': 'Chỉnh số lượng / hủy đơn in',
  'print.pricing': 'Sửa bảng giá in',
};

/** Hạn mức giảm giá theo vai trò. null = không giới hạn. */
export interface DiscountLimit {
  lineBp: number | null;
  orderBp: number | null;
  maxOrderMinor: number | null;
}
export type DiscountLimits = Record<RoleCode, DiscountLimit>;

export const DEFAULT_DISCOUNT_LIMITS: DiscountLimits = {
  cashier: { lineBp: 500, orderBp: 500, maxOrderMinor: null },
  manager: { lineBp: null, orderBp: null, maxOrderMinor: null },
  admin: { lineBp: null, orderBp: null, maxOrderMinor: null },
  operator: { lineBp: 0, orderBp: 0, maxOrderMinor: 0 },
};
