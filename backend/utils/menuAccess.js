// Centralized menu/feature permission definitions and helpers for:
//   Super Admin -> Business (Businesses.EnabledFeatures)
//   Business Owner -> Employee (Users.MenuAccess, capped by Businesses.EnabledFeatures)

const AVAILABLE_MENUS = [
  { key: 'dashboard', label: 'Dashboard', group: 'Operations', defaultForStaff: true },
  { key: 'pos', label: 'POS Counter', group: 'Operations', defaultForStaff: true },
  { key: 'medicines', label: 'Medicines', group: 'Catalog & Stock', defaultForStaff: true },
  { key: 'orders', label: 'Orders', group: 'Operations', defaultForStaff: true },
  { key: 'prescriptions', label: 'Prescriptions', group: 'Operations', defaultForStaff: true },
  { key: 'inventory', label: 'Inventory', group: 'Catalog & Stock', defaultForStaff: true },
  { key: 'users', label: 'Staff & Users', group: 'Management', defaultForStaff: true },
  { key: 'categories', label: 'Categories', group: 'Catalog & Stock', defaultForStaff: false },
  { key: 'vendors', label: 'Vendors', group: 'Procurement', defaultForStaff: false },
  { key: 'purchase-orders', label: 'Purchase Orders', group: 'Procurement', defaultForStaff: false },
  { key: 'distribution', label: 'Distribution & Wholesale', group: 'Distribution', defaultForStaff: false },
  { key: 'hrms', label: 'HRMS & Payroll', group: 'Management', defaultForStaff: false },
  { key: 'reports', label: 'Reports', group: 'Finance & Compliance', defaultForStaff: false },
  { key: 'compliance', label: 'Compliance Logs', group: 'Finance & Compliance', defaultForStaff: false },
  { key: 'settings', label: 'Settings', group: 'Management', defaultForStaff: false }
];

const ALL_MENU_KEYS = AVAILABLE_MENUS.map((m) => m.key);
const VALID_MENU_SET = new Set(ALL_MENU_KEYS);
const DEFAULT_STAFF_MENUS = AVAILABLE_MENUS.filter((m) => m.defaultForStaff).map((m) => m.key);
const PLATFORM_FULL_ACCESS_ROLES = ['SUPER_ADMIN', 'SUPPORT'];

function parseMenuAccess(raw) {
  if (raw === null || raw === undefined) return null;
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed)) return null;
  const seen = new Set();
  const clean = [];
  for (const item of parsed) {
    if (typeof item === 'string' && VALID_MENU_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      clean.push(item);
    }
  }
  return clean;
}

// Returns the list of feature keys enabled for a business.
// NULL means all features enabled (backwards compatible with existing tenants).
function getBusinessEnabledFeatures(rawEnabledFeatures) {
  const parsed = parseMenuAccess(rawEnabledFeatures);
  return parsed !== null ? parsed : [...ALL_MENU_KEYS];
}

function getEffectiveMenuAccess(user, businessEnabledFeaturesRaw) {
  if (!user) return [];
  const role = user.Role || user.role;
  if (PLATFORM_FULL_ACCESS_ROLES.includes(role)) {
    return [...ALL_MENU_KEYS];
  }

  const rawBizFeatures =
    businessEnabledFeaturesRaw !== undefined
      ? businessEnabledFeaturesRaw
      : (user.BusinessEnabledFeatures !== undefined
          ? user.BusinessEnabledFeatures
          : user.businessEnabledFeatures);
  const bizFeatures = getBusinessEnabledFeatures(rawBizFeatures);

  if (role === 'BUSINESS_OWNER') {
    return bizFeatures;
  }

  if (role === 'STAFF') {
    const custom = parseMenuAccess(user.MenuAccess !== undefined ? user.MenuAccess : user.menuAccess);
    const staffBase = custom !== null ? custom : DEFAULT_STAFF_MENUS;
    const bizSet = new Set(bizFeatures);
    return staffBase.filter((key) => bizSet.has(key));
  }

  return [];
}

function hasMenuAccess(user, menuKey) {
  if (!user || !menuKey) return false;
  if (Array.isArray(user.menuAccess)) {
    return user.menuAccess.includes(menuKey);
  }
  return getEffectiveMenuAccess(user).includes(menuKey);
}

function sanitizeMenuAccessInput(input) {
  if (input === undefined) return undefined;
  if (input === null) return null;
  if (!Array.isArray(input)) {
    throw new Error('Feature permissions must be an array of menu keys');
  }
  const seen = new Set();
  const clean = [];
  for (const key of input) {
    if (typeof key !== 'string' || !VALID_MENU_SET.has(key)) {
      throw new Error(`Invalid menu key: ${key}`);
    }
    if (!seen.has(key)) {
      seen.add(key);
      clean.push(key);
    }
  }
  return clean;
}

function normalizeUsername(raw) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  const trimmed = String(raw).trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

module.exports = {
  AVAILABLE_MENUS,
  ALL_MENU_KEYS,
  DEFAULT_STAFF_MENUS,
  parseMenuAccess,
  getBusinessEnabledFeatures,
  getEffectiveMenuAccess,
  hasMenuAccess,
  sanitizeMenuAccessInput,
  normalizeUsername
};
