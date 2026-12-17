// Shared menu definitions for HRMS access management, sidebar rendering, and route protection.

export const MENU_DEFINITIONS = [
  { key: 'dashboard', label: 'Dashboard', href: '/dashboard', group: 'Operations', defaultForStaff: true },
  { key: 'pos', label: 'POS Counter', href: '/pos', group: 'Operations', defaultForStaff: true },
  { key: 'medicines', label: 'Medicines', href: '/medicines', group: 'Catalog & Stock', defaultForStaff: true },
  { key: 'orders', label: 'Orders', href: '/orders', group: 'Operations', defaultForStaff: true },
  { key: 'prescriptions', label: 'Prescriptions', href: '/prescriptions', group: 'Operations', defaultForStaff: true },
  { key: 'inventory', label: 'Inventory', href: '/inventory', group: 'Catalog & Stock', defaultForStaff: true },
  { key: 'users', label: 'Staff & Users', href: '/users', group: 'Management', defaultForStaff: true },
  { key: 'categories', label: 'Categories', href: '/categories', group: 'Catalog & Stock', defaultForStaff: false },
  { key: 'vendors', label: 'Vendors', href: '/vendors', group: 'Procurement', defaultForStaff: false },
  { key: 'purchase-orders', label: 'Purchase Orders', href: '/purchase-orders', group: 'Procurement', defaultForStaff: false },
  { key: 'distribution', label: 'Distribution & Wholesale', href: '/distribution', group: 'Distribution', defaultForStaff: false },
  { key: 'hrms', label: 'HRMS & Payroll', href: '/hrms', group: 'Management', defaultForStaff: false },
  { key: 'reports', label: 'Reports', href: '/reports', group: 'Finance & Compliance', defaultForStaff: false },
  { key: 'compliance', label: 'Compliance Logs', href: '/compliance', group: 'Finance & Compliance', defaultForStaff: false },
  { key: 'settings', label: 'Settings', href: '/settings', group: 'Management', defaultForStaff: false }
];

export const ALL_MENU_KEYS = MENU_DEFINITIONS.map((m) => m.key);
export const DEFAULT_STAFF_MENUS = MENU_DEFINITIONS.filter((m) => m.defaultForStaff).map((m) => m.key);

export const MENU_PRESETS = [
  {
    id: 'cashier',
    label: 'Cashier / POS',
    menus: ['dashboard', 'pos', 'orders', 'medicines']
  },
  {
    id: 'pharmacist',
    label: 'Pharmacist (Default Staff)',
    menus: [...DEFAULT_STAFF_MENUS]
  },
  {
    id: 'inventory_manager',
    label: 'Inventory & Purchasing',
    menus: ['dashboard', 'medicines', 'inventory', 'categories', 'vendors', 'purchase-orders']
  },
  {
    id: 'manager',
    label: 'Store Manager (All)',
    menus: [...ALL_MENU_KEYS]
  }
];

export function getUserMenuAccess(user) {
  if (!user) return [];
  if (user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT') {
    return ALL_MENU_KEYS;
  }
  if (Array.isArray(user.menuAccess)) {
    return user.menuAccess;
  }
  if (user.role === 'BUSINESS_OWNER') {
    return Array.isArray(user.business?.enabledFeatures)
      ? user.business.enabledFeatures
      : ALL_MENU_KEYS;
  }
  if (user.role === 'STAFF') {
    return DEFAULT_STAFF_MENUS;
  }
  return [];
}

export function getBusinessAllowedMenus(user) {
  if (!user || user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT') {
    return MENU_DEFINITIONS;
  }
  const enabledKeys = Array.isArray(user.business?.enabledFeatures)
    ? user.business.enabledFeatures
    : (Array.isArray(user.menuAccess) ? user.menuAccess : ALL_MENU_KEYS);
  const allowedSet = new Set(enabledKeys);
  return MENU_DEFINITIONS.filter((m) => allowedSet.has(m.key));
}

export function userHasMenuAccess(user, menuKey) {
  if (!menuKey) return true;
  return getUserMenuAccess(user).includes(menuKey);
}

export function getDefaultHomePath(user, activeBusinessId) {
  if (!user) return '/login';
  if ((user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT') && !activeBusinessId) {
    return '/super-admin/dashboard';
  }
  const menus = getUserMenuAccess(user);
  if (menus.includes('dashboard')) return '/dashboard';
  const firstMenu = MENU_DEFINITIONS.find((m) => menus.includes(m.key));
  return firstMenu ? firstMenu.href : '/dashboard';
}

