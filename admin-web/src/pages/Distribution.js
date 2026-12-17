import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
  Package,
  Truck,
  FileText,
  Plus,
  Trash2,
  Printer,
  CreditCard,
  X,
  Wallet,
  Calendar,
  BookOpen
} from 'lucide-react';
import { useCurrency, formatCurrency } from '../utils/formatCurrency';
import { useTranslation } from '../i18n';

export const Distribution = () => {
  const { t } = useTranslation();
  const { currency, format } = useCurrency();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState('wholesale'); // 'wholesale' | 'batches' | 'ledger'

  // Wholesale invoice form state
  const [customerId, setCustomerId] = useState('');
  const [wsItems, setWsItems] = useState([{ medicineId: '', quantity: 10, bonusQuantity: 0, unitPrice: '' }]);
  const [discountPercent, setDiscountPercent] = useState('');
  const [discountValue, setDiscountValue] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('Credit');
  const [notes, setNotes] = useState('');
  const [completedInvoice, setCompletedInvoice] = useState(null);

  const hasPct = discountPercent !== '' && parseFloat(discountPercent) > 0;
  const hasVal = discountValue !== '' && parseFloat(discountValue) > 0;

  // Batch modal state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchForm, setBatchForm] = useState({
    medicineId: '',
    batchNumber: '',
    expiryDate: '',
    quantity: '',
    unitCost: ''
  });

  // Credit terms & payment modals
  const [creditModalAccount, setCreditModalAccount] = useState(null);
  const [creditForm, setCreditForm] = useState({ creditLimit: '', creditDays: '30' });
  const [paymentModalAccount, setPaymentModalAccount] = useState(null);
  const [paymentForm, setPaymentForm] = useState({ amount: '', paymentMethod: 'Bank Transfer', referenceNo: '', notes: '' });
  const [ledgerAccountId, setLedgerAccountId] = useState(null);

  // Queries
  const { data: medicines = [] } = useQuery(
    'dist-medicines',
    () => axios.get('/api/medicines?limit=200').then(res => res.data.data.medicines || [])
  );
  const { data: accounts = [], isLoading: accountsLoading } = useQuery(
    'dist-accounts',
    () => axios.get('/api/distribution/accounts').then(res => res.data.data.accounts || [])
  );
  const { data: batches = [], isLoading: batchesLoading } = useQuery(
    'dist-batches',
    () => axios.get('/api/distribution/batches').then(res => res.data.data.batches || [])
  );
  const { data: ledgerData } = useQuery(
    ['dist-ledger', ledgerAccountId],
    () => axios.get(`/api/distribution/accounts/${ledgerAccountId}/ledger`).then(res => res.data.data),
    { enabled: Boolean(ledgerAccountId) }
  );

  // Mutations
  const createWholesaleMutation = useMutation(
    (payload) => axios.post('/api/distribution/orders', payload),
    {
      onSuccess: (res) => {
        toast.success('Wholesale invoice & delivery challan created');
        setCompletedInvoice(res.data.data);
        setWsItems([{ medicineId: '', quantity: 10, bonusQuantity: 0, unitPrice: '' }]);
        setDiscountPercent('');
        setDiscountValue('');
        setPaidAmount('0');
        setNotes('');
        queryClient.invalidateQueries('dist-medicines');
        queryClient.invalidateQueries('dist-batches');
        queryClient.invalidateQueries('dist-accounts');
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to create wholesale invoice')
    }
  );

  const createBatchMutation = useMutation(
    (payload) => axios.post('/api/distribution/batches', payload),
    {
      onSuccess: () => {
        toast.success('Batch added to inventory');
        setBatchModalOpen(false);
        setBatchForm({ medicineId: '', batchNumber: '', expiryDate: '', quantity: '', unitCost: '' });
        queryClient.invalidateQueries('dist-batches');
        queryClient.invalidateQueries('dist-medicines');
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to add batch')
    }
  );

  const updateCreditMutation = useMutation(
    ({ userId, payload }) => axios.put(`/api/distribution/accounts/${userId}/credit-terms`, payload),
    {
      onSuccess: () => {
        toast.success('Credit terms updated');
        setCreditModalAccount(null);
        queryClient.invalidateQueries('dist-accounts');
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to update credit terms')
    }
  );

  const recordPaymentMutation = useMutation(
    ({ userId, payload }) => axios.post(`/api/distribution/accounts/${userId}/payments`, payload),
    {
      onSuccess: () => {
        toast.success('Payment recorded to customer ledger');
        setPaymentModalAccount(null);
        setPaymentForm({ amount: '', paymentMethod: 'Bank Transfer', referenceNo: '', notes: '' });
        queryClient.invalidateQueries('dist-accounts');
        if (ledgerAccountId) queryClient.invalidateQueries(['dist-ledger', ledgerAccountId]);
      },
      onError: (err) => toast.error(err.response?.data?.message || 'Failed to record payment')
    }
  );

  const handleWsItemChange = (idx, field, value) => {
    const next = [...wsItems];
    next[idx] = { ...next[idx], [field]: value };
    if (field === 'medicineId') {
      const med = medicines.find((m) => String(m.id) === String(value));
      if (med) {
        next[idx].unitPrice = med.tradePrice != null ? String(med.tradePrice) : String(med.price);
      }
    }
    setWsItems(next);
  };

  const selectedAccount = accounts.find((a) => String(a.userId) === String(customerId));
  const grossTotal = wsItems.reduce((sum, i) => sum + ((parseInt(i.quantity, 10) || 0) * (parseFloat(i.unitPrice) || 0)), 0);

  const handleWholesaleSubmit = (e) => {
    e.preventDefault();
    if (!customerId) {
      toast.error('Please select a B2B customer / pharmacy');
      return;
    }
    const validItems = wsItems.filter((i) => i.medicineId && parseInt(i.quantity, 10) > 0);
    if (validItems.length === 0) {
      toast.error('Add at least one medicine');
      return;
    }
    createWholesaleMutation.mutate({
      customerId: parseInt(customerId, 10),
      items: validItems.map((i) => ({
        medicineId: parseInt(i.medicineId, 10),
        quantity: parseInt(i.quantity, 10),
        bonusQuantity: parseInt(i.bonusQuantity, 10) || 0,
        ...(i.unitPrice !== '' ? { unitPrice: parseFloat(i.unitPrice) } : {})
      })),
      discountPercent: hasPct ? parseFloat(discountPercent) : 0,
      discountValue: hasVal ? parseFloat(discountValue) : 0,
      paidAmount: parseFloat(paidAmount) || 0,
      paymentMethod,
      notes: notes.trim() || null
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Truck className="w-6 h-6 text-blue-600" />
            {t('Distribution & Wholesale')}
          </h1>
          <p className="text-sm text-gray-500">
            {t('FEFO batch dispatch, B2B credit accounts, trade pricing, and bonus schemes')}
          </p>
        </div>

        <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('wholesale')}
            className={`px-3 py-2 rounded-lg transition-colors ${activeTab === 'wholesale' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}
          >
            {t('Wholesale Invoice')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('batches')}
            className={`px-3 py-2 rounded-lg transition-colors ${activeTab === 'batches' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}
          >
            {t('Batches (FEFO)')} ({batches.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`px-3 py-2 rounded-lg transition-colors ${activeTab === 'ledger' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}
          >
            {t('Credit Ledger')}
          </button>
        </div>
      </div>

      {/* TAB 1: WHOLESALE INVOICE & DELIVERY CHALLAN */}
      {activeTab === 'wholesale' && (
        <form onSubmit={handleWholesaleSubmit} className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">{t('B2B Customer / Pharmacy')} *</label>
              <select
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
              >
                <option value="">{t('-- Select Wholesale Buyer --')}</option>
                {accounts.map((a) => (
                  <option key={a.userId} value={a.userId}>
                    {a.name} ({t('Bal:')} {format(a.currentBalance)}{a.creditLimit > 0 ? ` / ${t('Limit:')} ${format(a.creditLimit)}` : ''})
                  </option>
                ))}
              </select>
            </div>
            {selectedAccount && (
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-xs flex flex-wrap gap-4 items-center">
                <div>
                  <span className="text-gray-500 block">{t('Current Balance')}</span>
                  <strong className="text-sm text-blue-900">{format(selectedAccount.currentBalance)}</strong>
                </div>
                <div>
                  <span className="text-gray-500 block">{t('Credit Limit')}</span>
                  <strong className="text-sm text-gray-900">{selectedAccount.creditLimit > 0 ? format(selectedAccount.creditLimit) : t('No Limit')}</strong>
                </div>
                <div>
                  <span className="text-gray-500 block">{t('Terms')}</span>
                  <strong className="text-sm text-gray-900">{selectedAccount.creditDays > 0 ? `Net ${selectedAccount.creditDays}d` : t('Due on Receipt')}</strong>
                </div>
              </div>
            )}
          </div>

          {/* Line items with Trade Price + Bonus Qty */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-600">{t('Dispatch Items (FEFO Auto-Batch)')}</h3>
              <button
                type="button"
                onClick={() => setWsItems([...wsItems, { medicineId: '', quantity: 10, bonusQuantity: 0, unitPrice: '' }])}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> {t('Add Line')}
              </button>
            </div>

            <div className="space-y-2">
              {wsItems.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-gray-50 p-2.5 rounded-xl border border-gray-200 text-xs">
                  <div className="col-span-12 sm:col-span-5">
                    <select
                      required
                      value={item.medicineId}
                      onChange={(e) => handleWsItemChange(idx, 'medicineId', e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                    >
                      <option value="">{t('-- Select Medicine --')}</option>
                      {medicines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({t('Stock:')} {m.stock} {m.baseUnit || 'Piece'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder={t('Qty')}
                      title={t('Billed Quantity')}
                      value={item.quantity}
                      onChange={(e) => handleWsItemChange(idx, 'quantity', e.target.value)}
                      className="w-full px-2 py-1.5 border border-gray-300 rounded-lg text-center font-semibold bg-white"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <input
                      type="number"
                      min="0"
                      placeholder={t('Bonus')}
                      title={t('Free Bonus Qty (e.g. 10+1)')}
                      value={item.bonusQuantity}
                      onChange={(e) => handleWsItemChange(idx, 'bonusQuantity', e.target.value)}
                      className="w-full px-2 py-1.5 border border-emerald-300 bg-emerald-50/40 rounded-lg text-center font-semibold"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder={t('Trade Price')}
                      title={t('Wholesale Trade Price')}
                      value={item.unitPrice}
                      onChange={(e) => handleWsItemChange(idx, 'unitPrice', e.target.value)}
                      className="w-full px-2 py-1.5 border border-gray-300 rounded-lg text-end font-bold bg-white"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1 text-end">
                    {wsItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setWsItems(wsItems.filter((_, i) => i !== idx))}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Discount (mutually exclusive) + Payment & Credit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-gray-100 text-xs">
            <div>
              <label className="font-semibold text-gray-700 block mb-1">{t('Discount (%)')}</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                disabled={hasVal}
                value={discountPercent}
                onChange={(e) => { setDiscountPercent(e.target.value); if (parseFloat(e.target.value) > 0) setDiscountValue(''); }}
                placeholder={hasVal ? t('Disabled') : '0%'}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg disabled:bg-gray-100"
              />
            </div>
            <div>
              <label className="font-semibold text-gray-700 block mb-1">{t('Discount (Value)')}</label>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={hasPct}
                value={discountValue}
                onChange={(e) => { setDiscountValue(e.target.value); if (parseFloat(e.target.value) > 0) setDiscountPercent(''); }}
                placeholder={hasPct ? t('Disabled') : '0.00'}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg disabled:bg-gray-100"
              />
            </div>
            <div>
              <label className="font-semibold text-gray-700 block mb-1">{t('Paid Now (0 = Full Credit)')} ({currency})</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={paidAmount}
                onChange={(e) => setPaidAmount(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg font-bold"
              />
            </div>
            <div>
              <label className="font-semibold text-gray-700 block mb-1">{t('Payment Mode')}</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
              >
                <option value="Credit">{t('Credit Account')}</option>
                <option value="Bank Transfer">{t('Bank Transfer')}</option>
                <option value="Cash">{t('Cash')}</option>
                <option value="Cheque">{t('Cheque')}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-gray-100">
            <div className="text-sm font-bold text-gray-800">
              {t('Estimated Gross:')} <span className="text-blue-700">{format(grossTotal)}</span>
            </div>
            <button
              type="submit"
              disabled={createWholesaleMutation.isLoading}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl shadow-sm inline-flex items-center gap-2"
            >
              <FileText className="w-4 h-4" />
              {createWholesaleMutation.isLoading ? t('Generating...') : t('Create Wholesale Invoice & Challan')}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: BATCHES & FEFO EXPIRY */}
      {activeTab === 'batches' && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              {t('Batch Inventory (Sorted by FEFO — Soonest Expiry First)')}
            </h2>
            <button
              type="button"
              onClick={() => setBatchModalOpen(true)}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> {t('Add Batch')}
            </button>
          </div>
          {batchesLoading ? (
            <div className="p-8 text-center text-sm text-gray-500">{t('Loading batches...')}</div>
          ) : batches.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">
              <Package className="w-10 h-10 mx-auto text-gray-300 mb-2" />
              {t('No batches recorded yet. Add a batch or receive a Purchase Order with batch & expiry details.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs text-start">
                <thead className="bg-gray-50 uppercase text-gray-500 font-semibold">
                  <tr>
                    <th className="px-4 py-3">{t('Medicine')}</th>
                    <th className="px-4 py-3">{t('Batch #')}</th>
                    <th className="px-4 py-3">{t('Expiry Date')}</th>
                    <th className="px-4 py-3">{t('Status')}</th>
                    <th className="px-4 py-3 text-end">{t('Remaining')}</th>
                    <th className="px-4 py-3 text-end">{t('Unit Cost')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {batches.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-semibold text-gray-900">{b.medicineName}</td>
                      <td className="px-4 py-3 font-mono font-bold text-blue-700">{b.batchNumber}</td>
                      <td className="px-4 py-3">{String(b.expiryDate).slice(0, 10)}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          b.expiryStatus === 'Expired'
                            ? 'bg-red-100 text-red-700'
                            : b.expiryStatus === 'Near-Expiry'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-green-100 text-green-700'
                        }`}>
                          {t(b.expiryStatus)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-end font-bold">{b.quantityRemaining} {b.baseUnit}</td>
                      <td className="px-4 py-3 text-end">{format(b.unitCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: B2B CUSTOMER CREDIT LEDGER */}
      {activeTab === 'ledger' && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="p-4 border-b border-gray-100">
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-blue-600" />
              {t('B2B Customer Credit Accounts & Receivables')}
            </h2>
          </div>
          {accountsLoading ? (
            <div className="p-8 text-center text-sm text-gray-500">{t('Loading accounts...')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs text-start">
                <thead className="bg-gray-50 uppercase text-gray-500 font-semibold">
                  <tr>
                    <th className="px-4 py-3">{t('Customer / Pharmacy')}</th>
                    <th className="px-4 py-3 text-end">{t('Credit Limit')}</th>
                    <th className="px-4 py-3 text-center">{t('Terms')}</th>
                    <th className="px-4 py-3 text-end">{t('Outstanding Balance')}</th>
                    <th className="px-4 py-3 text-end">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {accounts.map((acc) => (
                    <tr key={acc.userId} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-bold text-gray-900">{acc.name}</div>
                        <div className="text-[11px] text-gray-500">{acc.email} {acc.phone && `• ${acc.phone}`}</div>
                      </td>
                      <td className="px-4 py-3 text-end font-semibold">{acc.creditLimit > 0 ? format(acc.creditLimit) : '—'}</td>
                      <td className="px-4 py-3 text-center">{acc.creditDays > 0 ? `Net ${acc.creditDays}d` : '—'}</td>
                      <td className={`px-4 py-3 text-end font-bold ${acc.currentBalance > 0 ? 'text-red-600' : 'text-green-700'}`}>
                        {format(acc.currentBalance)}
                      </td>
                      <td className="px-4 py-3 text-end space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCreditModalAccount(acc);
                            setCreditForm({ creditLimit: String(acc.creditLimit || 0), creditDays: String(acc.creditDays || 30) });
                          }}
                          className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold"
                        >
                          {t('Terms')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentModalAccount(acc);
                            setPaymentForm({ amount: acc.currentBalance > 0 ? String(acc.currentBalance) : '', paymentMethod: 'Bank Transfer', referenceNo: '', notes: '' });
                          }}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
                        >
                          <CreditCard className="w-3 h-3" /> {t('Receive Payment')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLedgerAccountId(acc.userId)}
                          className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3 h-3" /> {t('Statement')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Printable Wholesale Invoice & Delivery Challan Modal */}
      {completedInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-gray-900">{t('Wholesale Invoice & Delivery Challan')} #{completedInvoice.invoiceNumber}</h3>
              <button onClick={() => setCompletedInvoice(null)}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            <div className="p-4 bg-gray-50 rounded-xl border border-dashed border-gray-300 text-xs font-mono space-y-3">
              <div className="flex justify-between">
                <div>
                  <div className="font-bold text-sm">{completedInvoice.business?.name}</div>
                  {completedInvoice.business?.taxRegistrationNumber && <div>TRN/EIN: {completedInvoice.business.taxRegistrationNumber}</div>}
                </div>
                <div className="text-end">
                  <div className="font-bold">{completedInvoice.invoiceNumber}</div>
                  <div>{t('Buyer:')} {completedInvoice.customer?.name}</div>
                  {completedInvoice.dueDate && <div>{t('Due Date:')} {completedInvoice.dueDate}</div>}
                </div>
              </div>
              <table className="w-full text-start border-t border-b border-gray-300">
                <thead>
                  <tr className="border-b border-gray-300">
                    <th className="py-1">{t('Item')}</th>
                    <th className="py-1">{t('Batch / Exp')}</th>
                    <th className="py-1 text-center">{t('Qty + Bonus')}</th>
                    <th className="py-1 text-end">{t('TP')}</th>
                    <th className="py-1 text-end">{t('Total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {completedInvoice.items.map((it, i) => (
                    <tr key={i} className="border-b border-gray-100">
                      <td className="py-1 font-semibold">{it.name}</td>
                      <td className="py-1">{it.batchNumber ? `${it.batchNumber} (${String(it.batchExpiry || '').slice(0, 10)})` : '—'}</td>
                      <td className="py-1 text-center">{it.quantity}{it.bonusQuantity > 0 ? ` + ${it.bonusQuantity} Free` : ''}</td>
                      <td className="py-1 text-end">{formatCurrency(it.price, completedInvoice.currency)}</td>
                      <td className="py-1 text-end font-bold">{formatCurrency(it.lineTotal, completedInvoice.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="space-y-1 text-end">
                <div>{t('Subtotal:')} {formatCurrency(completedInvoice.subtotal, completedInvoice.currency)}</div>
                {completedInvoice.discountAmount > 0 && <div>{t('Discount:')} -{formatCurrency(completedInvoice.discountAmount, completedInvoice.currency)}</div>}
                {completedInvoice.taxAmount > 0 && <div>{t('Tax:')} {formatCurrency(completedInvoice.taxAmount, completedInvoice.currency)}</div>}
                <div className="font-bold text-sm">{t('Invoice Total:')} {formatCurrency(completedInvoice.totalAmount, completedInvoice.currency)}</div>
                <div>{t('Paid Now:')} {formatCurrency(completedInvoice.paidAmount, completedInvoice.currency)} | {t('Balance Due:')} {formatCurrency(completedInvoice.dueAmount, completedInvoice.currency)}</div>
                <div className="font-bold">{t('Customer New Ledger Balance:')} {formatCurrency(completedInvoice.customer?.newBalance, completedInvoice.currency)}</div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => window.print()} className="px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5">
                <Printer className="w-4 h-4" /> {t('Print')}
              </button>
              <button onClick={() => setCompletedInvoice(null)} className="px-4 py-2 bg-gray-100 text-gray-700 text-xs font-bold rounded-lg">
                {t('Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Batch Modal */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createBatchMutation.mutate({
                medicineId: parseInt(batchForm.medicineId, 10),
                batchNumber: batchForm.batchNumber,
                expiryDate: batchForm.expiryDate,
                quantity: parseInt(batchForm.quantity, 10),
                unitCost: parseFloat(batchForm.unitCost) || 0
              });
            }}
            className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-base text-gray-900">{t('Add Medicine Batch')}</h3>
              <button type="button" onClick={() => setBatchModalOpen(false)}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            <div>
              <label className="font-semibold block mb-1">{t('Medicine')} *</label>
              <select required value={batchForm.medicineId} onChange={(e) => setBatchForm({ ...batchForm, medicineId: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white">
                <option value="">{t('-- Select Medicine --')}</option>
                {medicines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold block mb-1">{t('Batch Number')} *</label>
                <input required type="text" placeholder="e.g. B-2027-A" value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
              </div>
              <div>
                <label className="font-semibold block mb-1">{t('Expiry Date')} *</label>
                <input required type="date" value={batchForm.expiryDate} onChange={(e) => setBatchForm({ ...batchForm, expiryDate: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold block mb-1">{t('Quantity (Pieces)')} *</label>
                <input required type="number" min="1" value={batchForm.quantity} onChange={(e) => setBatchForm({ ...batchForm, quantity: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="font-semibold block mb-1">{t('Unit Cost')}</label>
                <input type="number" step="0.01" min="0" value={batchForm.unitCost} onChange={(e) => setBatchForm({ ...batchForm, unitCost: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setBatchModalOpen(false)} className="px-4 py-2 rounded-lg bg-gray-100 font-semibold">{t('Cancel')}</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white font-bold">{t('Save Batch')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Credit Terms Modal */}
      {creditModalAccount && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateCreditMutation.mutate({
                userId: creditModalAccount.userId,
                payload: { creditLimit: parseFloat(creditForm.creditLimit) || 0, creditDays: parseInt(creditForm.creditDays, 10) || 0 }
              });
            }}
            className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-sm">{t('Credit Terms:')} {creditModalAccount.name}</h3>
              <button type="button" onClick={() => setCreditModalAccount(null)}><X className="w-4 h-4 text-gray-400" /></button>
            </div>
            <div>
              <label className="font-semibold block mb-1">{t('Credit Limit')} ({currency})</label>
              <input type="number" min="0" step="0.01" value={creditForm.creditLimit} onChange={(e) => setCreditForm({ ...creditForm, creditLimit: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
            </div>
            <div>
              <label className="font-semibold block mb-1">{t('Credit Days (e.g. 30)')}</label>
              <input type="number" min="0" max="365" value={creditForm.creditDays} onChange={(e) => setCreditForm({ ...creditForm, creditDays: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreditModalAccount(null)} className="px-3 py-1.5 rounded-lg bg-gray-100 font-semibold">{t('Cancel')}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">{t('Save')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Receive Payment Modal */}
      {paymentModalAccount && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordPaymentMutation.mutate({
                userId: paymentModalAccount.userId,
                payload: {
                  amount: parseFloat(paymentForm.amount),
                  paymentMethod: paymentForm.paymentMethod,
                  referenceNo: paymentForm.referenceNo || null,
                  notes: paymentForm.notes || null
                }
              });
            }}
            className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-6 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-sm">{t('Receive Payment:')} {paymentModalAccount.name}</h3>
              <button type="button" onClick={() => setPaymentModalAccount(null)}><X className="w-4 h-4 text-gray-400" /></button>
            </div>
            <p className="text-gray-600">{t('Current Balance:')} <strong>{format(paymentModalAccount.currentBalance)}</strong></p>
            <div>
              <label className="font-semibold block mb-1">{t('Amount Received')} ({currency}) *</label>
              <input required type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-bold" />
            </div>
            <div>
              <label className="font-semibold block mb-1">{t('Method')}</label>
              <select value={paymentForm.paymentMethod} onChange={(e) => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value })} className="w-full px-3 py-2 border rounded-lg bg-white">
                <option value="Bank Transfer">{t('Bank Transfer')}</option>
                <option value="Cash">{t('Cash')}</option>
                <option value="Cheque">{t('Cheque')}</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">{t('Reference / Cheque #')}</label>
              <input type="text" value={paymentForm.referenceNo} onChange={(e) => setPaymentForm({ ...paymentForm, referenceNo: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPaymentModalAccount(null)} className="px-3 py-1.5 rounded-lg bg-gray-100 font-semibold">{t('Cancel')}</button>
              <button type="submit" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">{t('Record Payment')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Statement Modal */}
      {ledgerAccountId && ledgerData && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-base">{t('Ledger Statement:')} {ledgerData.customer?.name}</h3>
              <button onClick={() => setLedgerAccountId(null)}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            <div className="flex justify-between bg-gray-50 p-3 rounded-xl font-semibold">
              <span>{t('Balance:')} <strong className="text-red-600">{format(ledgerData.customer?.currentBalance || 0)}</strong></span>
              <span>{t('Limit:')} {format(ledgerData.customer?.creditLimit || 0)}</span>
            </div>
            <table className="w-full text-start divide-y divide-gray-200">
              <thead className="bg-gray-50 text-gray-500 uppercase">
                <tr>
                  <th className="py-2 px-2">{t('Date')}</th>
                  <th className="py-2 px-2">{t('Type')}</th>
                  <th className="py-2 px-2">{t('Ref / Notes')}</th>
                  <th className="py-2 px-2 text-end">{t('Debit')}</th>
                  <th className="py-2 px-2 text-end">{t('Credit')}</th>
                  <th className="py-2 px-2 text-end">{t('Balance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {(ledgerData.entries || []).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 px-2">{new Date(e.createdAt).toLocaleDateString()}</td>
                    <td className="py-2 px-2 font-semibold">{e.entryType}</td>
                    <td className="py-2 px-2 text-gray-600">{e.referenceNo || e.notes || '—'}</td>
                    <td className="py-2 px-2 text-end text-red-600">{e.debit > 0 ? format(e.debit) : '—'}</td>
                    <td className="py-2 px-2 text-end text-emerald-700">{e.credit > 0 ? format(e.credit) : '—'}</td>
                    <td className="py-2 px-2 text-end font-bold">{format(e.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default Distribution;

