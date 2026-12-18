import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Printer,
  CheckCircle,
  CreditCard,
  Banknote,
  Smartphone,
  RefreshCw,
  X,
  FileText,
  ShieldCheck,
  Building2,
  WifiOff,
  CloudOff,
  UploadCloud,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCurrency, formatCurrency } from '../utils/formatCurrency';
import { useTranslation } from '../i18n';
import { calculateLocalOrderTax } from '../utils/localTaxEngine';
import {
  savePosCatalog,
  loadPosCatalog,
  queueOfflineOrder,
  listOfflineOrders,
  removeOfflineOrder,
  applyPendingOutboxStock,
  syncOfflineOutbox,
  isOfflineBlockedMedicine,
  isNetworkOfflineError,
  generateClientRef,
  OFFLINE_QUEUE_EVENT
} from '../utils/offlinePos';

/**
 * Payment methods are region-aware: Pakistan-only wallets are never offered
 * to other tenants, while insurance copay and bank transfer cover the other
 * markets. Ids are kept as the human-readable labels expected by the
 * /api/orders/pos payload.
 */
const getPaymentMethods = (country) => {
  const market = String(country || '').toLowerCase();
  const isPakistan = market.includes('pakistan') || market === 'pk';
  const methods = [
    { id: 'Cash', label: 'Cash', icon: Banknote },
    { id: 'Credit Card', label: 'Card', icon: CreditCard },
    { id: 'Debit Card', label: 'Debit', icon: CreditCard },
    { id: 'Bank Transfer', label: 'Bank Transfer', icon: Building2 }
  ];

  if (isPakistan) {
    methods.push(
      { id: 'JazzCash', label: 'JazzCash', icon: Smartphone },
      { id: 'Easypaisa', label: 'Easypaisa', icon: Smartphone }
    );
  } else {
    methods.push({ id: 'Insurance Copay', label: 'Insurance Copay', icon: ShieldCheck });
  }

  return methods;
};

export const POS = () => {
  const { t } = useTranslation();
  const { user, activeBusinessId } = useAuth();
  const { currency, format } = useCurrency();
  const queryClient = useQueryClient();
  const receiptRef = useRef();
  const effectiveBusinessId = activeBusinessId || user?.businessId || user?.business?.id || null;

  // Offline & Sync state
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [cachedCatalog, setCachedCatalog] = useState({ medicines: [], categories: [], customers: [], cachedAt: null });
  const [pendingOrders, setPendingOrders] = useState([]);
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Salt & AI Alternative Finder state
  const [saltResult, setSaltResult] = useState(null);
  const [saltLoading, setSaltLoading] = useState(false);

  const handleSaltSearch = async (queryOverride) => {
    const q = (queryOverride !== undefined ? queryOverride : searchTerm).trim();
    if (q.length < 2) {
      toast.error('Enter at least 2 characters to search salts / alternatives');
      return;
    }
    if (!isOnline) {
      toast.error('Salt / AI lookup requires an online connection');
      return;
    }
    setSaltLoading(true);
    try {
      const res = await axios.get(`/api/medicines/alternatives?q=${encodeURIComponent(q)}`);
      if (res.data.success) {
        setSaltResult(res.data.data);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to find salt alternatives');
    } finally {
      setSaltLoading(false);
    }
  };

  // Search and filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');

  // Cart state
  const [cart, setCart] = useState([]);
  const [customerType, setCustomerType] = useState('walkin_guest'); // 'walkin_guest', 'walkin_details', 'registered'
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [discountPercent, setDiscountPercent] = useState('');
  const [discountValue, setDiscountValue] = useState('');
  const [amountTendered, setAmountTendered] = useState('');
  const [notes, setNotes] = useState('');

  // Mutually-exclusive discount flags
  const hasPercentDiscount = discountPercent !== '' && parseFloat(discountPercent) > 0;
  const hasValueDiscount = discountValue !== '' && parseFloat(discountValue) > 0;

  const handleDiscountPercentChange = (val) => {
    setDiscountPercent(val);
    if (val !== '' && parseFloat(val) > 0) {
      setDiscountValue('');
    }
  };

  const handleDiscountValueChange = (val) => {
    setDiscountValue(val);
    if (val !== '' && parseFloat(val) > 0) {
      setDiscountPercent('');
    }
  };

  // Payment options follow the tenant's market (business country).
  const businessCountry =
    user?.business?.country ||
    user?.business?.Country ||
    user?.country ||
    user?.Country ||
    navigator.language ||
    '';
  const paymentMethods = useMemo(() => getPaymentMethods(businessCountry), [businessCountry]);

  useEffect(() => {
    if (!paymentMethods.some(method => method.id === paymentMethod)) {
      setPaymentMethod('Cash');
    }
  }, [paymentMethods, paymentMethod]);

  // Real-time tax preview state from backend
  const [taxPreview, setTaxPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Receipt modal state
  const [completedOrder, setCompletedOrder] = useState(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);

  // Fetch medicines catalog (auto-caches into IndexedDB for Offline POS)
  const { data: medicinesData, isLoading: medicinesLoading, refetch: refetchMedicines } = useQuery(
    ['pos-medicines', effectiveBusinessId],
    () => axios.get('/api/medicines?limit=100').then(res => res.data.data.medicines || []),
    {
      enabled: isOnline,
      retry: false,
      onSuccess: (meds) => savePosCatalog(effectiveBusinessId, { medicines: meds })
    }
  );

  // Fetch categories
  const { data: categoriesData } = useQuery(
    ['pos-categories', effectiveBusinessId],
    () => axios.get('/api/categories').then(res => res.data.data.categories || []),
    {
      enabled: isOnline,
      retry: false,
      onSuccess: (cats) => savePosCatalog(effectiveBusinessId, { categories: cats })
    }
  );

  // Fetch registered users/customers
  const { data: usersData } = useQuery(
    ['pos-users', effectiveBusinessId],
    () => axios.get('/api/users?role=CUSTOMER').then(res => res.data.data.users || []),
    {
      enabled: isOnline && customerType === 'registered',
      retry: false,
      onSuccess: (custs) => savePosCatalog(effectiveBusinessId, { customers: custs })
    }
  );

  const refreshPendingQueue = async () => {
    const list = await listOfflineOrders(effectiveBusinessId);
    setPendingOrders(list);
  };

  const handleSyncNow = async (silent = false) => {
    if (!navigator.onLine) {
      if (!silent) toast.error('Still offline — connect to the internet to sync');
      return;
    }
    setSyncing(true);
    try {
      const result = await syncOfflineOutbox(effectiveBusinessId, axios);
      await refreshPendingQueue();
      if (result.synced > 0) {
        toast.success(`Synced ${result.synced} offline order${result.synced > 1 ? 's' : ''}`);
        queryClient.invalidateQueries('pos-medicines');
        queryClient.invalidateQueries('recent-orders');
        queryClient.invalidateQueries('business-analytics');
      } else if (!silent && result.failed === 0) {
        toast.success('All offline orders are already synced');
      }
      if (result.failed > 0) {
        toast.error(`${result.failed} offline order(s) need attention — open Pending Sync`);
      }
    } finally {
      setSyncing(false);
    }
  };

  // Load IndexedDB cache & pending queue on mount and watch online/offline transitions
  useEffect(() => {
    let mounted = true;
    loadPosCatalog(effectiveBusinessId).then((cached) => {
      if (mounted && cached) setCachedCatalog(cached);
    });
    refreshPendingQueue();

    const onOnline = () => {
      setIsOnline(true);
      toast.success('Back online — syncing pending offline sales...');
      handleSyncNow(true);
    };
    const onOffline = () => {
      setIsOnline(false);
      toast('Offline mode active — OTC POS sales will queue locally', { icon: '📡' });
    };
    const onQueueChange = () => refreshPendingQueue();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    return () => {
      mounted = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveBusinessId]);

  const effectiveMedicines = useMemo(() => {
    const raw = medicinesData || cachedCatalog.medicines || [];
    return applyPendingOutboxStock(raw, pendingOrders);
  }, [medicinesData, cachedCatalog.medicines, pendingOrders]);
  const effectiveCategories = categoriesData || cachedCatalog.categories || [];
  const effectiveUsers = usersData || cachedCatalog.customers || [];

  // Live tax preview effect whenever cart items or discounts change (falls back to localTaxEngine offline)
  useEffect(() => {
    if (cart.length === 0) {
      setTaxPreview(null);
      return;
    }

    const computeLocally = () => {
      try {
        const localRes = calculateLocalOrderTax(
          cart,
          user?.business || { taxEnabled: true, taxRate: 0, currency },
          {
            discountPercent: hasPercentDiscount ? parseFloat(discountPercent) : 0,
            discountValue: hasValueDiscount ? parseFloat(discountValue) : 0
          }
        );
        setTaxPreview(localRes);
      } catch (e) {
        console.error('Local tax preview error:', e);
      }
    };

    if (!isOnline) {
      computeLocally();
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setPreviewLoading(true);
        const res = await axios.post('/api/orders/preview-tax', {
          items: cart.map(i => ({ medicineId: i.id, quantity: i.quantity })),
          discountPercent: hasPercentDiscount ? parseFloat(discountPercent) : 0,
          discountValue: hasValueDiscount ? parseFloat(discountValue) : 0
        });
        if (res.data.success) {
          setTaxPreview(res.data.data);
        }
      } catch (err) {
        if (isNetworkOfflineError(err)) {
          setIsOnline(false);
          computeLocally();
        } else {
          console.error('Tax preview error:', err);
        }
      } finally {
        setPreviewLoading(false);
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [cart, discountPercent, discountValue, hasPercentDiscount, hasValueDiscount, isOnline, user, currency]);

  // Filtered medicines
  const filteredMedicines = useMemo(() => {
    return effectiveMedicines.filter(med => {
      const matchesSearch = med.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (med.manufacturer && med.manufacturer.toLowerCase().includes(searchTerm.toLowerCase()));
      const matchesCategory =
        selectedCategory === 'ALL' ||
        med.category === selectedCategory ||
        med.category?.name === selectedCategory ||
        String(med.categoryId ?? '') === String(selectedCategory) ||
        String(med.category?.id ?? '') === String(selectedCategory);
      return matchesSearch && matchesCategory && med.isActive !== false;
    });
  }, [effectiveMedicines, searchTerm, selectedCategory]);

  // Cart fallback calculations
  const rawSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  }, [cart]);

  const grandTotal = taxPreview ? taxPreview.totalAmount : rawSubtotal;
  const subtotalAmount = taxPreview ? taxPreview.subtotal : rawSubtotal;
  const discountAmount = taxPreview ? (taxPreview.discountAmount || 0) : 0;
  const taxAmount = taxPreview ? taxPreview.taxAmount : 0;
  const taxRate = taxPreview ? taxPreview.taxRate : 0;

  const changeDue = useMemo(() => {
    const tendered = parseFloat(amountTendered) || 0;
    return Math.max(0, tendered - grandTotal);
  }, [amountTendered, grandTotal]);

  // Cart handlers
  const addToCart = (med) => {
    if (!isOnline && isOfflineBlockedMedicine(med)) {
      toast.error(`"${med.name}" is controlled / prescription-only and requires an online connection.`);
      return;
    }
    if (med.stock <= 0) {
      toast.error(`${med.name} is out of stock`);
      return;
    }

    setCart(prevCart => {
      const existing = prevCart.find(item => item.id === med.id);
      if (existing) {
        if (existing.quantity >= med.stock) {
          toast.error(`Cannot add more than available stock (${med.stock})`);
          return prevCart;
        }
        return prevCart.map(item =>
          item.id === med.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      } else {
        return [...prevCart, {
          id: med.id,
          name: med.name,
          price: parseFloat(med.price),
          stock: med.stock,
          quantity: 1,
          purchaseUnit: med.purchaseUnit || 'Box',
          baseUnit: med.baseUnit || 'Piece',
          unitsPerPack: parseInt(med.unitsPerPack, 10) || 1,
          isTaxable: med.isTaxable !== false,
          priceIncludesTax: Boolean(med.priceIncludesTax),
          deaSchedule: med.deaSchedule,
          uaeClassification: med.uaeClassification,
          requiresPrescription: med.requiresPrescription
        }];
      }
    });
  };

  const updateQuantity = (id, delta) => {
    setCart(prevCart => {
      return prevCart.map(item => {
        if (item.id === id) {
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          if (newQty > item.stock) {
            toast.error(`Only ${item.stock} units available in stock`);
            return item;
          }
          return { ...item, quantity: newQty };
        }
        return item;
      }).filter(Boolean);
    });
  };

  const setDirectQuantity = (id, qtyStr) => {
    const qty = parseInt(qtyStr, 10);
    if (isNaN(qty) || qty <= 0) return;

    setCart(prevCart => {
      return prevCart.map(item => {
        if (item.id === id) {
          if (qty > item.stock) {
            toast.error(`Only ${item.stock} units available`);
            return { ...item, quantity: item.stock };
          }
          return { ...item, quantity: qty };
        }
        return item;
      });
    });
  };

  const removeFromCart = (id) => {
    setCart(prevCart => prevCart.filter(item => item.id !== id));
  };

  const clearCart = () => {
    setCart([]);
    setDiscountPercent('');
    setDiscountValue('');
    setAmountTendered('');
    setNotes('');
    setTaxPreview(null);
  };

  const queueOrderLocally = async (payload, snapshotCart) => {
    const localTax = calculateLocalOrderTax(
      snapshotCart,
      user?.business || { taxEnabled: true, taxRate: 0, currency },
      { discountPercent: payload.discountPercent, discountValue: payload.discountValue }
    );
    const entry = await queueOfflineOrder({
      businessId: effectiveBusinessId,
      payload,
      summary: {
        subtotal: localTax.subtotal,
        discountAmount: localTax.discountAmount,
        taxRate: localTax.taxRate,
        taxAmount: localTax.taxAmount,
        totalAmount: localTax.totalAmount,
        currency: localTax.currency,
        customerName: payload.customerName,
        paymentMethod: payload.paymentMethod,
        itemCount: snapshotCart.reduce((s, i) => s + i.quantity, 0)
      }
    });

    setCompletedOrder({
      orderId: entry.tempNumber,
      isOfflineReceipt: true,
      orderDate: entry.createdAt,
      paymentMethod: payload.paymentMethod,
      subtotal: localTax.subtotal,
      discountAmount: localTax.discountAmount,
      taxRate: localTax.taxRate,
      taxAmount: localTax.taxAmount,
      totalAmount: localTax.totalAmount,
      currency: localTax.currency,
      customer: { name: payload.customerName, phone: payload.customerPhone },
      cashier: { id: user?.id, name: user?.name },
      business: user?.business || {},
      items: localTax.items.map((i) => ({
        medicineId: i.medicineId,
        name: i.name,
        quantity: i.quantity,
        price: i.price,
        isTaxable: i.isTaxable,
        priceIncludesTax: i.priceIncludesTax,
        subtotal: i.lineSubtotal,
        taxAmount: i.lineTax,
        lineTotal: i.lineTotal
      }))
    });
    setReceiptModalOpen(true);
    toast.success(`Saved offline (${entry.tempNumber}) — will sync automatically when online`);
    clearCart();
    await refreshPendingQueue();
  };

  // Checkout Mutation
  const checkoutMutation = useMutation(
    ({ payload }) => axios.post('/api/orders/pos', payload),
    {
      onSuccess: (res) => {
        const orderData = res.data.data;
        setCompletedOrder(orderData);
        setReceiptModalOpen(true);
        toast.success('Sale completed successfully!');
        clearCart();
        queryClient.invalidateQueries('pos-medicines');
        queryClient.invalidateQueries('recent-orders');
        queryClient.invalidateQueries('business-analytics');
      },
      onError: async (err, variables) => {
        if (isNetworkOfflineError(err)) {
          setIsOnline(false);
          const hasBlocked = (variables?.snapshotCart || []).some((item) => isOfflineBlockedMedicine(item));
          if (hasBlocked) {
            toast.error('Connection lost — controlled/prescription items cannot be completed offline');
            return;
          }
          await queueOrderLocally(variables.payload, variables.snapshotCart);
          return;
        }
        toast.error(err.response?.data?.message || 'Failed to complete sale');
      }
    }
  );

  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast.error('Your cart is empty');
      return;
    }

    if (!isOnline) {
      const blockedItem = cart.find((item) => isOfflineBlockedMedicine(item));
      if (blockedItem) {
        toast.error(`"${blockedItem.name}" is controlled / prescription-only and cannot be sold offline.`);
        return;
      }
    }

    let finalCustomerName = 'Walk-in Guest';
    let finalCustomerPhone = null;
    let finalUserId = null;

    if (customerType === 'walkin_details') {
      finalCustomerName = customerName.trim() || 'Walk-in Customer';
      finalCustomerPhone = customerPhone.trim() || null;
    } else if (customerType === 'registered') {
      const selectedUser = effectiveUsers?.find(u => u.id === parseInt(selectedUserId, 10));
      if (!selectedUser) {
        toast.error('Please select a registered customer');
        return;
      }
      finalUserId = selectedUser.id;
      finalCustomerName = selectedUser.name;
      finalCustomerPhone = selectedUser.phone;
    }

    const payload = {
      clientRef: generateClientRef(),
      items: cart.map(item => ({
        medicineId: item.id,
        quantity: item.quantity
      })),
      paymentMethod,
      discountPercent: hasPercentDiscount ? parseFloat(discountPercent) : 0,
      discountValue: hasValueDiscount ? parseFloat(discountValue) : 0,
      customerName: finalCustomerName,
      customerPhone: finalCustomerPhone,
      userId: finalUserId,
      notes: notes.trim() || null
    };

    if (!isOnline) {
      await queueOrderLocally(payload, [...cart]);
      return;
    }

    checkoutMutation.mutate({ payload, snapshotCart: [...cart] });
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="h-[calc(100vh-5rem)] flex flex-col">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-gray-200 gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <ShoppingCart className="w-6 h-6 text-blue-600" />
            {t('Point of Sale (POS) Counter')}
          </h1>
          <p className="text-xs text-gray-500">
            {t('Cashier:')} <span className="font-semibold text-gray-700">{user?.name}</span> {t('| Currency:')} <span className="font-bold text-blue-700">{currency}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isOnline && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-amber-100 text-amber-800 border border-amber-300">
              <WifiOff className="w-3.5 h-3.5" />
              {t('Offline Mode (OTC Only)')}
            </span>
          )}
          {pendingOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setQueueModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 shadow-sm"
            >
              <CloudOff className="w-3.5 h-3.5" />
              {t('Pending Sync')} ({pendingOrders.length})
            </button>
          )}
          <button
            onClick={() => refetchMedicines()}
            disabled={!isOnline}
            className="inline-flex items-center px-3 py-1.5 text-xs font-medium rounded-lg text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 disabled:opacity-50 shadow-sm"
          >
            <RefreshCw className="w-3.5 h-3.5 me-1.5" />
            {t('Refresh Catalog')}
          </button>
        </div>
      </div>

      {/* Main Grid: Left side catalog, Right side cart */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 pt-4 overflow-hidden">
        {/* Left Side: Medicine Catalog (7 columns on desktop) */}
        <div className="lg:col-span-7 flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          {/* Search and Category filters */}
          <div className="p-3 border-b border-gray-100 bg-gray-50 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute start-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('Search medicine name, salt, or brand not in store...')}
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    if (!e.target.value.trim()) setSaltResult(null);
                  }}
                  className="w-full ps-9 pe-8 py-2 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                />
                {searchTerm && (
                  <button
                    onClick={() => { setSearchTerm(''); setSaltResult(null); }}
                    className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={!isOnline || saltLoading || searchTerm.trim().length < 2}
                onClick={() => handleSaltSearch()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white whitespace-nowrap shadow-sm"
                title={t('Identify active salt(s) and find in-stock alternatives')}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {saltLoading ? t('Searching...') : t('Find Salt / AI')}
              </button>
            </div>

            {/* Salt & AI Alternative Finder Result Panel */}
            {saltResult && (
              <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-indigo-950 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                        {saltResult.resolvedBrand || saltResult.query}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                        {saltResult.source === 'ai_gemini'
                          ? t('Gemini AI')
                          : saltResult.source === 'local_reference' || saltResult.source === 'store_catalog'
                            ? t('Local Drug DB')
                            : saltResult.source === 'builtin_reference'
                              ? t('Reference DB')
                              : t('Salt Match')}
                      </span>
                    </div>
                    {saltResult.salts?.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        <span className="text-[11px] font-semibold text-gray-600">{t('Active Salt(s):')}</span>
                        {saltResult.salts.map((salt, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-900 font-bold text-[11px]">
                            {salt}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-600 mt-1">
                        {t('No salt match found for this name.')} {!saltResult.aiConfigured && t('(Set GEMINI_API_KEY on server for AI fallback.)')}
                      </p>
                    )}
                  </div>
                  <button type="button" onClick={() => setSaltResult(null)} className="text-gray-400 hover:text-gray-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {saltResult.salts?.length > 0 && (
                  <>
                    <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                      {t(saltResult.safetyNotice)}
                    </p>
                    {saltResult.alternatives?.length > 0 ? (
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        <p className="text-[11px] font-bold text-gray-700">
                          {t('In-Store Alternatives with Same Salt')} ({saltResult.alternatives.length}):
                        </p>
                        {saltResult.alternatives.map((alt) => (
                          <div key={alt.id} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-indigo-100">
                            <div className="min-w-0">
                              <div className="font-bold text-gray-900 truncate">{alt.name}</div>
                              <div className="text-[10px] text-gray-500 truncate">
                                {alt.activeIngredients || alt.matchedSalts?.join(' + ')} • {t('Stock:')} <strong className="text-emerald-700">{alt.stock}</strong>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-bold text-blue-700">{format(alt.price)}</span>
                              <button
                                type="button"
                                onClick={() => addToCart(alt)}
                                className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                              >
                                + {t('Add')}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-gray-600">
                        {t('No in-stock alternatives containing these salts were found in your store.')}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Category pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <button
                onClick={() => setSelectedCategory('ALL')}
                className={`px-3 py-1 rounded-full whitespace-nowrap font-medium transition-colors ${selectedCategory === 'ALL'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                  }`}
              >
                {t('All Items')}
              </button>
              {effectiveCategories?.map(cat => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.name)}
                  className={`px-3 py-1 rounded-full whitespace-nowrap font-medium transition-colors ${selectedCategory === cat.name
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                    }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          </div>

          {/* Medicines Grid */}
          <div className="flex-1 p-3 overflow-y-auto">
            {medicinesLoading ? (
              <div className="flex items-center justify-center h-48">
                <RefreshCw className="w-6 h-6 animate-spin text-blue-600" />
              </div>
            ) : filteredMedicines.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <FileText className="w-10 h-10 mx-auto text-gray-300 mb-2" />
                <p className="text-sm font-medium">{t('No medicines match your search')}</p>
                <p className="text-xs text-gray-400 mt-1">{t('Try a different name or find alternatives by active salt')}</p>
                {searchTerm.trim().length >= 2 && isOnline && (
                  <button
                    type="button"
                    onClick={() => handleSaltSearch(searchTerm)}
                    disabled={saltLoading}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {t('Find Salt & In-Store Alternatives for')} "{searchTerm.trim()}"
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 gap-3">
                {filteredMedicines.map(med => {
const isOutOfStock = med.stock <= 0;
                  const isLowStock = med.stock > 0 && med.stock < 10;
                  const inCartItem = cart.find(i => i.id === med.id);

                  return (
                    <div
                      key={med.id}
                      onClick={() => !isOutOfStock && addToCart(med)}
                      className={`relative flex flex-col justify-between p-3 rounded-xl border text-start transition-all ${isOutOfStock
                          ? 'bg-gray-50 border-gray-200 opacity-60 cursor-not-allowed'
                          : 'bg-white border-gray-200 hover:border-blue-500 hover:shadow-md cursor-pointer group'
                        }`}
                    >
                      {inCartItem && (
                        <span className="absolute -top-2 -end-2 bg-blue-600 text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-bold shadow-md">
                          {inCartItem.quantity}
                        </span>
                      )}

                      <div>
                        <div className="flex items-start justify-between gap-1">
                          <h3 className="text-xs font-bold text-gray-900 line-clamp-2 group-hover:text-blue-600">
                            {med.name}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                          <span className="text-[10px] text-gray-500">
                            {(typeof med.category === 'object' ? med.category?.name : med.category) || t('General')}
                          </span>
                          {med.isTaxable === false && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-green-50 text-green-700 border border-green-200">
                              {t('Exempt')}
                            </span>
                          )}
                          {med.priceIncludesTax && (
                            <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {t('Incl. Tax')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between">
                        <div>
                          <span className="text-xs font-bold text-blue-700">{format(med.price)}</span>
                        </div>
                        <div>
                          {isOutOfStock ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-100 text-red-700">
                              {t('Out')}
                            </span>
                          ) : (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${isLowStock ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'
                              }`}>
                              {med.stock} {t('in stock')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Active Cart & Checkout (5 columns on desktop) */}
        <div className="lg:col-span-5 flex flex-col bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          {/* Cart Header */}
          <div className="p-3 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-blue-600" />
              <span className="font-bold text-gray-900 text-sm">{t('Active Cart')}</span>
              <span className="px-2 py-0.5 text-xs font-bold bg-blue-100 text-blue-800 rounded-full">
                {cart.reduce((s, i) => s + i.quantity, 0)} {t('items')}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-xs text-red-600 hover:text-red-800 font-medium flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t('Clear')}
              </button>
            )}
          </div>

          {/* Customer Selection Tabs */}
          <div className="p-2 border-b border-gray-100 bg-white">
            <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-lg text-xs font-medium">
              <button
                onClick={() => setCustomerType('walkin_guest')}
                className={`py-1 rounded-md transition-colors ${customerType === 'walkin_guest' ? 'bg-white text-blue-700 font-bold shadow-sm' : 'text-gray-600'
                  }`}
              >
                {t('Guest')}
              </button>
              <button
                onClick={() => setCustomerType('walkin_details')}
                className={`py-1 rounded-md transition-colors ${customerType === 'walkin_details' ? 'bg-white text-blue-700 font-bold shadow-sm' : 'text-gray-600'
                  }`}
              >
                {t('Walk-in Details')}
              </button>
              <button
                onClick={() => setCustomerType('registered')}
                className={`py-1 rounded-md transition-colors ${customerType === 'registered' ? 'bg-white text-blue-700 font-bold shadow-sm' : 'text-gray-600'
                  }`}
              >
                {t('Registered')}
              </button>
            </div>

            {/* Customer Inputs */}
            {customerType === 'walkin_details' && (
              <div className="grid grid-cols-2 gap-2 mt-2 pt-1">
                <input
                  type="text"
                  placeholder={t('Customer Name')}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  placeholder={t('Phone Number')}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500"
                />
              </div>
            )}

            {customerType === 'registered' && (
              <div className="mt-2 pt-1">
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500 bg-white"
                >
                  <option value="">{t('-- Select Customer --')}</option>
                  {effectiveUsers?.map(u => (
                    <option key={u.id} value={u.id}>{u.name} ({u.phone || u.email})</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Cart Items List */}
          <div className="flex-1 p-3 overflow-y-auto divide-y divide-gray-100">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-400 py-8">
                <ShoppingCart className="w-10 h-10 text-gray-200 mb-2" />
                <p className="text-sm font-medium text-gray-500">{t('Cart is empty')}</p>
                <p className="text-xs text-gray-400">{t('Click on items from catalog to add')}</p>
              </div>
            ) : (
              cart.map(item => {
const previewItem = taxPreview?.items?.find(pi => pi.medicineId === item.id);
                const isTaxable = previewItem ? previewItem.isTaxable : item.isTaxable;

                return (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-xs font-semibold text-gray-900 truncate">{item.name}</h4>
                        <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${isTaxable ? 'bg-blue-100 text-blue-800' : 'bg-green-100 text-green-800'}`}>
                          {isTaxable ? t('[T]') : t('[E]')}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500">
                        {format(item.price)} × {item.quantity} = <span className="font-bold text-gray-800">{format(item.price * item.quantity)}</span>
                      </p>
                    </div>

                    {/* Quantity controls */}
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => updateQuantity(item.id, -1)}
                        className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 font-bold"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min="1"
                        max={item.stock}
                        value={item.quantity}
                        onChange={(e) => setDirectQuantity(item.id, e.target.value)}
                        className="w-10 text-center text-xs py-0.5 font-bold border border-gray-200 rounded"
                      />
                      <button
                        onClick={() => updateQuantity(item.id, 1)}
                        className="w-6 h-6 rounded bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 font-bold"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      {item.unitsPerPack > 1 && (
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.id, item.unitsPerPack)}
                          title={`+${item.unitsPerPack} ${item.baseUnit || 'Piece'} (1 ${item.purchaseUnit || 'Box'})`}
                          className="px-1.5 h-6 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold"
                        >
                          +{item.unitsPerPack}
                        </button>
                      )}
                      <button
                        onClick={() => removeFromCart(item.id)}
                        className="p-1 text-red-500 hover:text-red-700 ms-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Checkout & Payment Area */}
          <div className="p-3 border-t border-gray-200 bg-gray-50 space-y-3">
            {/* Payment Method Selector */}
            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                {t('Payment Method')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 text-xs">
                {paymentMethods.map(m => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPaymentMethod(m.id)}
                    className={`py-1.5 px-1 rounded-lg border text-center font-medium flex flex-col items-center justify-center gap-1 transition-colors ${paymentMethod === m.id
                        ? 'border-blue-600 bg-blue-50 text-blue-700 font-bold'
                        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                      }`}
                  >
                    <m.icon className="w-3.5 h-3.5" />
                    <span className="text-[10px]">{t(m.label)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Mutually-Exclusive Discount (% vs Value) */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-medium text-gray-600 block">
                  {t('Discount (%)')}
                </label>
                <input
                  id="pos-discount-percent"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  disabled={hasValueDiscount}
                  placeholder={hasValueDiscount ? t('Disabled (value active)') : '0%'}
                  value={discountPercent}
                  onChange={(e) => handleDiscountPercentChange(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500 bg-white font-semibold disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-gray-600 block">
                  {t('Discount (Value)')}
                </label>
                <input
                  id="pos-discount-value"
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={hasPercentDiscount}
                  placeholder={hasPercentDiscount ? t('Disabled (% active)') : '0.00'}
                  value={discountValue}
                  onChange={(e) => handleDiscountValueChange(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500 bg-white font-semibold disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                />
              </div>
            </div>

            {/* Cash Tendered & Change */}
            {paymentMethod === 'Cash' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-gray-600 block">{t('Amount Tendered')}</label>
                  <input
                    type="number"
                    placeholder={t('e.g. 100')}
                    value={amountTendered}
                    onChange={(e) => setAmountTendered(e.target.value)}
                    className="w-full px-2.5 py-1 text-xs border border-gray-300 rounded-md outline-none focus:border-blue-500 bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-gray-600 block">{t('Change Due')}</label>
                  <div className="px-2.5 py-1 text-xs bg-gray-200 border border-gray-300 rounded-md font-bold text-gray-800">
                    {format(changeDue)}
                  </div>
                </div>
              </div>
            )}

            {/* Total breakdown */}
            <div className="bg-white p-2.5 rounded-lg border border-gray-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>{t('Subtotal:')}</span>
                <span className="font-semibold">{format(subtotalAmount)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    {t('Discount')} {hasPercentDiscount ? `(${discountPercent}%)` : ''}:
                  </span>
                  <span className="font-semibold">-{format(discountAmount)}</span>
                </div>
              )}
              {taxRate > 0 && (
                <div className="flex justify-between text-gray-600">
                  <span>{t('Tax (')}{((taxRate) * 100).toFixed(2)}%):</span>
                  <span className="font-semibold">{format(taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-gray-100">
                <span className="text-sm font-bold text-gray-900">{t('Payable Total:')}</span>
                <span className="text-base font-black text-blue-700">{format(grandTotal)}</span>
              </div>
            </div>

            {/* Complete Sale Button */}
            <button
              disabled={cart.length === 0 || checkoutMutation.isLoading || previewLoading}
              onClick={handleCheckout}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-bold text-sm rounded-lg shadow-md transition-all flex items-center justify-center gap-2"
            >
              {checkoutMutation.isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  {t('Processing Sale...')}
                </>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  {t('Complete Sale (')}{format(grandTotal)})
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Printable Receipt Modal */}
      {receiptModalOpen && completedOrder && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black bg-opacity-60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-green-600 font-bold">
                <CheckCircle className="w-5 h-5" />
                <span>{t('Transaction Successful')}</span>
              </div>
              <button
                onClick={() => setReceiptModalOpen(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Printable Receipt Area */}
            <div ref={receiptRef} className="printable-receipt p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300 text-xs text-gray-800 font-mono space-y-3 print:p-0 print:border-none print:bg-white">
              <div className="text-center space-y-1">
                <h2 className="font-bold text-base uppercase text-gray-900">{completedOrder.business?.name || t('MMS Pharmacy')}</h2>
                {completedOrder.business?.legalName && (
                  <p className="text-[10px] text-gray-500 font-semibold">{completedOrder.business?.legalName}</p>
                )}
                <p className="text-[11px] text-gray-600">{completedOrder.business?.address}</p>
                <p className="text-[11px] text-gray-600">{t('Tel:')} {completedOrder.business?.phone || t('N/A')}</p>

                {/* Compliance Credentials */}
                {completedOrder.business?.taxRegistrationNumber && (
                  <p className="text-[10px] text-gray-700 font-bold">{t('TRN / Tax ID:')} {completedOrder.business?.taxRegistrationNumber}</p>
                )}
                {completedOrder.business?.licenseNumber && (
                  <p className="text-[10px] text-gray-700">{t('Lic #:')} {completedOrder.business?.licenseNumber}</p>
                )}
                {completedOrder.business?.pharmacistInChargeName && (
                  <p className="text-[10px] text-gray-700">{t('PIC:')} {completedOrder.business?.pharmacistInChargeName}</p>
                )}

                <div className="border-b border-gray-300 my-2"></div>
                <p className="font-bold text-xs">
                  {completedOrder.isOfflineReceipt ? t('OFFLINE RECEIPT (PENDING SYNC)') : t('OFFICIAL SALES RECEIPT')}
                </p>
                <p className="text-[11px]">{t('Invoice: #')}{completedOrder.orderId} | {new Date(completedOrder.orderDate).toLocaleString()}</p>
                <p className="text-[11px]">{t('Cashier:')} {completedOrder.cashier?.name} {t('| Cust:')} {completedOrder.customer?.name}</p>
              </div>

              <div className="border-b border-gray-300 my-2"></div>

              {/* Items Table */}
              <table className="w-full text-start">
                <thead>
                  <tr className="border-b border-gray-300 text-[10px] uppercase font-bold">
                    <th className="pb-1">{t('Item')}</th>
                    <th className="pb-1 text-center">{t('Qty')}</th>
                    <th className="pb-1 text-end">{t('Price')}</th>
                    <th className="pb-1 text-end">{t('Total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {completedOrder.items?.map((item, idx) => (
                    <tr key={idx} className="py-1">
                      <td className="py-1 font-semibold truncate max-w-[120px]">
                        {item.name} {item.isTaxable === false ? t('[E]') : t('[T]')}
                      </td>
                      <td className="py-1 text-center">{item.quantity}</td>
                      <td className="py-1 text-end">{formatCurrency(item.price, completedOrder.currency)}</td>
                      <td className="py-1 text-end font-bold">{formatCurrency(item.subtotal, completedOrder.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-b border-gray-300 my-2"></div>

              {/* Totals */}
              <div className="space-y-1 text-end">
                <div className="flex justify-between text-[11px] text-gray-700">
                  <span>{t('Subtotal:')}</span>
                  <span>{formatCurrency(completedOrder.subtotal, completedOrder.currency)}</span>
                </div>
                {parseFloat(completedOrder.discountAmount) > 0 && (
                  <div className="flex justify-between text-[11px] text-emerald-700">
                    <span>{t('Discount:')}</span>
                    <span>-{formatCurrency(completedOrder.discountAmount, completedOrder.currency)}</span>
                  </div>
                )}
                {parseFloat(completedOrder.taxAmount) > 0 && (
                  <div className="flex justify-between text-[11px] text-gray-700">
                    <span>{t('Tax (')}{((parseFloat(completedOrder.taxRate) || 0) * 100).toFixed(2)}%):</span>
                    <span>{formatCurrency(completedOrder.taxAmount, completedOrder.currency)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-gray-900 pt-1 border-t border-gray-200">
                  <span>{t('GRAND TOTAL:')}</span>
                  <span>{formatCurrency(completedOrder.totalAmount, completedOrder.currency)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-gray-600 pt-1">
                  <span>{t('Payment Method:')}</span>
                  <span>{completedOrder.paymentMethod}</span>
                </div>
              </div>

              <div className="border-t border-gray-300 pt-3 text-center text-[10px] text-gray-500">
                <p>{t('Thank you for choosing')} {completedOrder.business?.name}!</p>
                <p className="mt-0.5">{t('Medicines sold are non-refundable once unsealed.')}</p>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={handlePrint}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-sm"
              >
                <Printer className="w-4 h-4" />
                {t('Print Receipt')}
              </button>
              <button
                onClick={() => setReceiptModalOpen(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg font-bold text-xs"
              >
                {t('Close & Next Sale')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Pending Offline Orders Sync Modal */}
      {queueModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black bg-opacity-60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 font-bold text-gray-900">
                <CloudOff className="w-5 h-5 text-blue-600" />
                <span>{t('Offline Pending Orders')} ({pendingOrders.length})</span>
              </div>
              <button onClick={() => setQueueModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {pendingOrders.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-6">{t('No pending offline orders.')}</p>
            ) : (
              <div className="space-y-2">
                {pendingOrders.map((entry) => (
                  <div key={entry.clientRef} className="p-3 rounded-xl border border-gray-200 bg-gray-50 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-gray-900">{entry.tempNumber}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          entry.status === 'FAILED' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {entry.status}
                        </span>
                      </div>
                      <p className="text-gray-600">
                        {entry.summary?.customerName || 'Walk-in'} • {entry.summary?.itemCount || 0} {t('items')} • {entry.summary?.paymentMethod}
                      </p>
                      <p className="font-bold text-blue-700">
                        {formatCurrency(entry.summary?.totalAmount || 0, entry.summary?.currency || currency)}
                      </p>
                      {entry.lastError && (
                        <p className="text-[11px] text-red-600 font-medium">{entry.lastError}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeOfflineOrder(entry.clientRef).then(refreshPendingQueue)}
                      className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      title={t('Discard offline order')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setQueueModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                {t('Close')}
              </button>
              <button
                type="button"
                disabled={!isOnline || syncing || pendingOrders.length === 0}
                onClick={() => handleSyncNow(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-sm"
              >
                <UploadCloud className="w-4 h-4" />
                {syncing ? t('Syncing...') : t('Sync Now')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default POS;

