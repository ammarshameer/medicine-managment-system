import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n';
import { getUserMenuAccess } from '../utils/menuAccess';
import { countOfflineOrders, OFFLINE_QUEUE_EVENT } from '../utils/offlinePos';
import {
  LayoutDashboard,
  Calculator,
  Pill,
  ShoppingCart,
  Users,
  Tag,
  FileText,
  Package,
  Truck,
  ClipboardList,
  UserCheck,
  BarChart3,
  Building2,
  Menu,
  X,
  LogOut,
  UserPlus,
  ChevronDown,
  ShieldAlert,
  ShieldCheck,
  Settings as SettingsIcon,
  WifiOff,
  CloudOff
} from 'lucide-react';

export const Layout = ({ children }) => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user,
    logout,
    isPlatformAdmin,
    activeBusinessId,
    activeBusiness,
    businesses,
    switchToBusiness
  } = useAuth();
  const { lang, setLang, t } = useTranslation();

  const effectiveBusinessId = activeBusinessId || user?.businessId || user?.business?.id || null;

  useEffect(() => {
    const refreshCount = () => {
      countOfflineOrders(effectiveBusinessId).then(setPendingOfflineCount).catch(() => {});
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    refreshCount();
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, refreshCount);
    };
  }, [effectiveBusinessId]);

  // Navigation for Business Owners (Full features)
  const businessOwnerNavigation = [
    { key: 'dashboard', name: t('Dashboard'), href: '/dashboard', icon: LayoutDashboard },
    { key: 'pos', name: t('POS Counter'), href: '/pos', icon: Calculator, badge: t('Active') },
    { key: 'medicines', name: t('Medicines'), href: '/medicines', icon: Pill },
    { key: 'orders', name: t('Orders'), href: '/orders', icon: ShoppingCart },
    { key: 'prescriptions', name: t('Prescriptions'), href: '/prescriptions', icon: FileText },
    { key: 'inventory', name: t('Inventory'), href: '/inventory', icon: Package },
    { key: 'vendors', name: t('Vendors'), href: '/vendors', icon: Truck },
    { key: 'purchase-orders', name: t('Purchase Orders'), href: '/purchase-orders', icon: ClipboardList },
    { key: 'distribution', name: t('Distribution'), href: '/distribution', icon: Package },
    { key: 'hrms', name: t('HRMS & Payroll'), href: '/hrms', icon: UserCheck },
    { key: 'users', name: t('Staff & Users'), href: '/users', icon: Users },
    { key: 'categories', name: t('Categories'), href: '/categories', icon: Tag },
    { key: 'reports', name: t('Reports'), href: '/reports', icon: BarChart3 },
    { key: 'compliance', name: t('Compliance Logs'), href: '/compliance', icon: ShieldCheck },
    { key: 'settings', name: t('Settings'), href: '/settings', icon: SettingsIcon },
  ];

  // Dynamic navigation based on Super Admin business features & BO employee permissions
  const userAllowedMenus = getUserMenuAccess(user);
  const ownerFilteredNavigation = businessOwnerNavigation.filter((item) =>
    userAllowedMenus.includes(item.key)
  );
  const staffNavigation = businessOwnerNavigation
    .filter((item) => userAllowedMenus.includes(item.key))
    .map((item) => (item.key === 'users' ? { ...item, name: t('Customers') } : item));

  // Navigation for Super Admin
  const superAdminNavigation = [
    { name: t('Dashboard'), href: '/super-admin/dashboard', icon: LayoutDashboard },
    { name: t('Businesses'), href: '/super-admin/businesses', icon: Building2 },
  ];

  // Platform admins inside a selected business get the full owner-level view
  // plus a link back to the platform console.
  const platformTenantNavigation = [
    ...businessOwnerNavigation,
    { name: t('Platform Console'), href: '/super-admin/dashboard', icon: Building2 }
  ];

  let navigation = ownerFilteredNavigation;
  if (user?.role === 'SUPER_ADMIN') {
    navigation = activeBusinessId ? platformTenantNavigation : superAdminNavigation;
  } else if (user?.role === 'SUPPORT') {
    navigation = platformTenantNavigation;
  } else if (user?.role === 'STAFF') {
    navigation = staffNavigation;
  }

  // Switching tenant must move the screen into that business, not leave the
  // user staring at the platform dashboard with only a toast as feedback.
  const handleBusinessChange = async (event) => {
    const businessId = event.target.value;
    const result = await switchToBusiness(businessId);
    if (!result.success) return;
    navigate(businessId ? '/dashboard' : '/super-admin/dashboard');
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Mobile sidebar */}
      <div className={`fixed inset-0 z-50 lg:hidden ${sidebarOpen ? '' : 'pointer-events-none'}`}>
        <div 
          className={`fixed inset-0 bg-gray-600 bg-opacity-75 transition-opacity ${sidebarOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setSidebarOpen(false)}
        />
        <div className={`fixed inset-y-0 start-0 flex w-64 flex-col bg-white transition-transform ${sidebarOpen ? 'translate-x-0' : 'ltr:-translate-x-full rtl:translate-x-full'}`}>
          <div className="flex h-16 items-center justify-between px-4 border-b">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold">
                M
              </div>
              <span className="text-lg font-bold text-gray-900">MMS Platform</span>
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="rounded-md p-2 text-gray-400 hover:bg-gray-100"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
          <div className="px-4 py-2 border-b bg-blue-50 space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-blue-800">
              {t('Role:')} {user?.role?.replace('_', ' ')}
            </span>
            {isPlatformAdmin && (
              <select
                aria-label={t('Select Business')}
                value={activeBusinessId || ''}
                onChange={handleBusinessChange}
                className="w-full rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-800"
              >
                <option value="">{t('Platform View')}</option>
                {businesses.map((business) => (
                  <option key={business.BusinessId} value={business.BusinessId}>
                    {business.BusinessName}
                  </option>
                ))}
              </select>
            )}
          </div>
          <nav className="flex-1 space-y-1 px-2 py-4 overflow-y-auto">
            {navigation.map((item) => {
              const isActive = location.pathname === item.href || (item.href !== '/dashboard' && location.pathname.startsWith(item.href));
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`group flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                  onClick={() => setSidebarOpen(false)}
                >
                  <div className="flex items-center">
                    <item.icon className={`me-3 h-5 w-5 ${isActive ? 'text-blue-600' : 'text-gray-400 group-hover:text-gray-600'}`} />
                    {item.name}
                  </div>
                  {item.badge && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Desktop sidebar */}
      <div className="hidden lg:fixed lg:inset-y-0 lg:start-0 lg:flex lg:w-64 lg:flex-col">
        <div className="flex flex-col flex-grow bg-white border-e border-gray-200">
          <div className="flex h-16 items-center px-6 border-b">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-lg shadow-sm">
                M
              </div>
              <div>
                <h1 className="text-base font-bold text-gray-900 leading-tight">MMS Portal</h1>
                <p className="text-xs text-gray-500">{user?.role?.replace('_', ' ')}</p>
              </div>
            </div>
          </div>
          <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
            {navigation.map((item) => {
              const isActive = location.pathname === item.href || (item.href !== '/dashboard' && item.href !== '/super-admin/dashboard' && location.pathname.startsWith(item.href));
              const offlineBlocked = !isOnline && item.key !== 'pos';
              return (
                <Link
                  key={item.name}
                  to={offlineBlocked ? '/pos' : item.href}
                  title={offlineBlocked ? t('Requires internet connection') : undefined}
                  className={`group flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-all ${
                    offlineBlocked
                      ? 'text-gray-400 cursor-not-allowed opacity-60'
                      : isActive
                        ? 'bg-blue-50 text-blue-700 font-semibold'
                        : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`}
                >
                  <div className="flex items-center">
                    <item.icon className={`me-3 h-5 w-5 transition-colors ${isActive && !offlineBlocked ? 'text-blue-600' : 'text-gray-400 group-hover:text-gray-600'}`} />
                    {item.name}
                  </div>
                  {offlineBlocked ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-500">
                      {t('Online')}
                    </span>
                  ) : item.badge && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-green-100 text-green-800">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          {user?.role === 'STAFF' && (
            <div className="p-3 m-3 bg-amber-50 rounded-lg border border-amber-200">
              <div className="flex items-center text-amber-800 text-xs font-medium">
                <ShieldAlert className="w-4 h-4 me-1 text-amber-600" />
                {t('Staff Operational Mode')}
              </div>
              <p className="text-[11px] text-amber-700 mt-1">
                {t('Financial reports & vendor purchasing are restricted.')}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Main content wrapper */}
      <div className="lg:ps-64 flex flex-col flex-1">
        {/* Top bar */}
        <div className="sticky top-0 z-40 flex h-16 items-center justify-between bg-white px-4 shadow-sm border-b border-gray-200 lg:px-6">
          <button
            onClick={() => setSidebarOpen(true)}
            className="rounded-md p-2 text-gray-500 hover:bg-gray-100 lg:hidden"
          >
            <Menu className="h-6 w-6" />
          </button>

          <div className="flex items-center gap-3">
            {isPlatformAdmin ? (
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-600" />
                <select
                  aria-label={t('Select Business')}
                  value={activeBusinessId || ''}
                  onChange={handleBusinessChange}
                  className="max-w-[240px] rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800"
                >
                  <option value="">{t('Platform View')}</option>
                  {businesses.map((business) => (
                    <option key={business.BusinessId} value={business.BusinessId}>
                      {business.BusinessName} ({business.BusinessCode})
                    </option>
                  ))}
                </select>
                {activeBusiness && (
                  <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    {activeBusiness.Country || 'USA'} • {activeBusiness.Currency || 'USD'}
                  </span>
                )}
              </div>
            ) : user?.business ? (
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-gray-900 hidden sm:inline">
                  {user.business.name || 'MMS Pharmacy'}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                  {user.business.country || 'USA'} • {user.business.currency || 'USD'}
                </span>
                {user.business.taxEnabled && (
                  <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-green-50 text-green-700 border border-green-200">
                    Tax: {((parseFloat(user.business.taxRate) || 0) * 100).toFixed(2)}%
                  </span>
                )}
              </div>
            ) : (
              <span className="text-sm font-medium text-gray-700 hidden sm:inline">
                {t('Pharmacy System')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-4">
            {/* Offline Status & Pending Sync Badge */}
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                <WifiOff className="w-3.5 h-3.5" />
                {t('Offline POS')}
              </span>
            )}
            {pendingOfflineCount > 0 && (
              <Link
                to="/pos"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200 hover:bg-blue-200"
              >
                <CloudOff className="w-3.5 h-3.5" />
                {t('Pending Sync:')} {pendingOfflineCount}
              </Link>
            )}

            {/* Language Switcher */}
            <div className="flex items-center bg-gray-100 p-0.5 rounded-lg text-xs font-bold">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-1 rounded-md transition-colors ${lang === 'en' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('ar')}
                className={`px-2 py-1 rounded-md transition-colors ${lang === 'ar' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
              >
                عربي
              </button>
            </div>

            {/* Quick POS link button */}
            {user?.role !== 'SUPER_ADMIN' && userAllowedMenus.includes('pos') && (
              <Link
                to="/pos"
                className="hidden sm:inline-flex items-center px-3 py-1.5 border border-transparent text-xs font-semibold rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700"
              >
                <Calculator className="w-3.5 h-3.5 me-1.5" />
                {t('pos') || 'Open POS Register'}
              </Link>
            )}

            {/* User profile dropdown */}
            <div className="relative">
              <button
                onClick={() => setUserMenuOpen(!userMenuOpen)}
                className="flex items-center gap-3 rounded-lg p-1.5 text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <div className="h-8 w-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-medium text-sm">
                  {user?.name?.charAt(0)?.toUpperCase() || 'U'}
                </div>
                <div className="hidden md:block text-start">
                  <span className="text-xs font-semibold block text-gray-900 leading-tight">{user?.name}</span>
                  <span className="text-[10px] text-gray-500 block leading-tight">{user?.role?.replace('_', ' ')}</span>
                </div>
                <ChevronDown className="h-4 w-4 text-gray-400" />
              </button>

              {userMenuOpen && (
                <div 
                  className="absolute end-0 mt-2 w-56 rounded-lg bg-white shadow-xl ring-1 ring-black ring-opacity-5 z-50 divide-y divide-gray-100"
                  onMouseLeave={() => setUserMenuOpen(false)}
                >
                  <div className="px-4 py-3">
                    <p className="text-xs font-medium text-gray-500">{t('Signed in as')}</p>
                    <p className="text-sm font-bold text-gray-900 truncate">{user?.name}</p>
                    <p className="text-xs text-gray-500 truncate">{user?.email}</p>
                  </div>
                  <div className="py-1">
                    {isPlatformAdmin && (
                      <Link
                        to="/super-admin/businesses/create"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex w-full items-center px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
                      >
                        <UserPlus className="me-3 h-4 w-4 text-gray-400" />
                        {t('Add Pharmacy Business')}
                      </Link>
                    )}
                    <button
                      onClick={handleLogout}
                      className="flex w-full items-center px-4 py-2 text-sm text-red-600 hover:bg-red-50"
                    >
                      <LogOut className="me-3 h-4 w-4 text-red-500" />
                      {t('Logout')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Page content */}
        <main className="p-4 lg:p-6 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
};
