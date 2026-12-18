import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import axios from 'axios';
import toast from 'react-hot-toast';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  AlertTriangle,
  Package,
  Loader2,
  X,
  Download,
  Upload,
  FileSpreadsheet,
  CheckCircle2
} from 'lucide-react';

import { Pagination } from '../components/Pagination';
import { useCurrency } from '../utils/formatCurrency';
import { useTranslation } from '../i18n';

const emptyForm = {
  name: '',
  activeIngredients: '',
  categoryId: '',
  description: '',
  price: '',
  stock: '',
  purchaseUnit: 'Box',
  baseUnit: 'Piece',
  unitsPerPack: '1',
  expiryDate: '',
  manufacturer: '',
  requiresPrescription: false,
  deaSchedule: 'None',
  uaeClassification: 'OTC',
  isTaxable: true,
  priceIncludesTax: false
};

export const Medicines = () => {
  const { t } = useTranslation();
  const { format } = useCurrency();
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [appliedCategory, setAppliedCategory] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [selectedMedicine, setSelectedMedicine] = useState(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importMode, setImportMode] = useState('upsert');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [exporting, setExporting] = useState(false);

  const queryClient = useQueryClient();

  const { data: medicinesData, isLoading, isFetching } = useQuery(
    ['medicines', page, limit, appliedSearch, appliedCategory],
    () => {
      const params = new URLSearchParams({
        page,
        limit,
        ...(appliedSearch && { search: appliedSearch }),
        ...(appliedCategory && { category: appliedCategory })
      });
      return axios.get(`/api/medicines?${params}`).then(res => res.data.data);
    },
    { keepPreviousData: true }
  );

  const { data: categoriesData } = useQuery(
    'categories',
    () => axios.get('/api/categories').then(res => res.data.data.categories),
    { enabled: true }
  );

  const deleteMutation = useMutation(
    (medicineId) => axios.delete(`/api/medicines/${medicineId}`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries('medicines');
        setShowDeleteModal(false);
        setSelectedMedicine(null);
      }
    }
  );

  const saveMutation = useMutation(
    (payload) => {
      const body = {
        name: payload.name.trim(),
        ...(payload.activeIngredients && { activeIngredients: payload.activeIngredients.trim() }),
        price: parseFloat(payload.price),
        stock: parseInt(payload.stock, 10),
        purchaseUnit: payload.purchaseUnit || 'Box',
        baseUnit: payload.baseUnit || 'Piece',
        unitsPerPack: Math.max(1, parseInt(payload.unitsPerPack, 10) || 1),
        requiresPrescription: !!payload.requiresPrescription,
        deaSchedule: payload.deaSchedule || 'None',
        uaeClassification: payload.uaeClassification || 'OTC',
        isTaxable: payload.isTaxable !== false,
        priceIncludesTax: payload.isTaxable !== false ? Boolean(payload.priceIncludesTax) : false,
        ...(payload.description && { description: payload.description }),
        ...(payload.manufacturer && { manufacturer: payload.manufacturer }),
        ...(payload.categoryId && { categoryId: parseInt(payload.categoryId, 10) }),
        ...(payload.expiryDate && { expiryDate: new Date(payload.expiryDate).toISOString() })
      };
      return editingMedicine
        ? axios.put(`/api/medicines/${editingMedicine.id}`, body)
        : axios.post('/api/medicines', body);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries('medicines');
        toast.success(editingMedicine ? 'Medicine updated' : 'Medicine created');
        closeFormModal();
      },
      onError: (err) => {
        toast.error(err?.response?.data?.message || 'Failed to save medicine');
      }
    }
  );

  const handleDelete = () => {
    if (selectedMedicine) {
      deleteMutation.mutate(selectedMedicine.id);
    }
  };

  const openAddModal = () => {
    setEditingMedicine(null);
    setFormData(emptyForm);
    setShowFormModal(true);
  };

  const openEditModal = (medicine) => {
    setEditingMedicine(medicine);
    setFormData({
      name: medicine.name || '',
      activeIngredients: medicine.activeIngredients || '',
      categoryId: medicine.category?.id ? String(medicine.category.id) : '',
      description: medicine.description || '',
      price: medicine.price != null ? String(medicine.price) : '',
      stock: medicine.stock != null ? String(medicine.stock) : '',
      purchaseUnit: medicine.purchaseUnit || 'Box',
      baseUnit: medicine.baseUnit || 'Piece',
      unitsPerPack: medicine.unitsPerPack != null ? String(medicine.unitsPerPack) : '1',
      expiryDate: medicine.expiryDate ? medicine.expiryDate.slice(0, 10) : '',
      manufacturer: medicine.manufacturer || '',
      requiresPrescription: !!medicine.requiresPrescription,
      deaSchedule: medicine.deaSchedule || 'None',
      uaeClassification: medicine.uaeClassification || 'OTC',
      isTaxable: medicine.isTaxable !== false,
      priceIncludesTax: Boolean(medicine.priceIncludesTax)
    });
    setShowFormModal(true);
  };

  const closeFormModal = () => {
    setShowFormModal(false);
    setEditingMedicine(null);
  };

  const handleFormChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => {
      const next = { ...prev, [name]: type === 'checkbox' ? checked : value };
      if (name === 'isTaxable' && !checked) {
        next.priceIncludesTax = false;
      }
      return next;
    });
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (!formData.name || formData.name.trim().length < 2) {
      toast.error('Name must be at least 2 characters');
      return;
    }
    if (formData.price === '' || isNaN(parseFloat(formData.price)) || parseFloat(formData.price) < 0) {
      toast.error('Enter a valid price');
      return;
    }
    if (formData.stock === '' || isNaN(parseInt(formData.stock, 10)) || parseInt(formData.stock, 10) < 0) {
      toast.error('Enter a valid stock quantity');
      return;
    }
    saveMutation.mutate(formData);
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setAppliedCategory(categoryInput);
    setPage(1);
  };

  const triggerBlobDownload = (blobData, fallbackName, headers = {}) => {
    const disposition = headers['content-disposition'] || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : fallbackName;
    const url = window.URL.createObjectURL(new Blob([blobData]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleExport = async (format = 'xlsx') => {
    try {
      setExporting(true);
      const params = new URLSearchParams({
        format,
        ...(appliedSearch && { search: appliedSearch }),
        ...(appliedCategory && { category: appliedCategory })
      });
      const res = await axios.get(`/api/medicines/export?${params}`, { responseType: 'blob' });
      triggerBlobDownload(res.data, `medicines-export.${format}`, res.headers);
      toast.success(t(`Exported medicines as ${format.toUpperCase()}`));
    } catch (err) {
      toast.error(err?.response?.data?.message || t('Failed to export medicines'));
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadTemplate = async (format = 'xlsx') => {
    try {
      const res = await axios.get(`/api/medicines/import-template?format=${format}`, {
        responseType: 'blob'
      });
      triggerBlobDownload(res.data, `medicines-import-template.${format}`, res.headers);
      toast.success(t('Template downloaded'));
    } catch (err) {
      toast.error(t('Failed to download template'));
    }
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!importFile) {
      toast.error(t('Please choose an Excel (.xlsx/.xls) or CSV (.csv) file'));
      return;
    }
    try {
      setImporting(true);
      setImportResult(null);
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('mode', importMode);
      const res = await axios.post('/api/medicines/import', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setImportResult(res.data.data);
      queryClient.invalidateQueries('medicines');
      queryClient.invalidateQueries('categories');
      toast.success(res.data.message || t('Medicines imported successfully'));
    } catch (err) {
      toast.error(err?.response?.data?.message || t('Failed to import medicines'));
    } finally {
      setImporting(false);
    }
  };

  const closeImportModal = () => {
    setShowImportModal(false);
    setImportFile(null);
    setImportResult(null);
  };

  if (isLoading && !medicinesData) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const medicines = medicinesData?.medicines || [];
  const pagination = medicinesData?.pagination || { total: 0, pages: 0 };
  const categoryOptions = categoriesData || [];
  const lowStockCount = medicines.filter(m => m.stock < 10).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{t('Medicine Management')}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            disabled={exporting}
            className="flex items-center px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors text-sm font-medium"
          >
            <Download className="h-4 w-4 me-1.5 text-green-600" />
            {t('Export Excel')}
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            disabled={exporting}
            className="flex items-center px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors text-sm font-medium"
          >
            <Download className="h-4 w-4 me-1.5 text-gray-600" />
            {t('Export CSV')}
          </button>
          <button
            type="button"
            onClick={() => {
              setImportFile(null);
              setImportResult(null);
              setShowImportModal(true);
            }}
            className="flex items-center px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors text-sm font-medium"
          >
            <Upload className="h-4 w-4 me-1.5" />
            {t('Import')}
          </button>
          <button
            onClick={openAddModal}
            className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
          >
            <Plus className="h-4 w-4 me-2" />
            {t('Add New Medicine')}
          </button>
        </div>
      </div>

      {/* Search and Filter Section */}
      <div className="bg-white shadow rounded-lg p-4">
        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-4">
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input
                type="text"
                placeholder={t('Search medicines...')}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="ps-10 pe-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 w-full"
              />
            </div>
          </div>
          <div className="sm:w-48">
            <select
              value={categoryInput}
              onChange={(e) => setCategoryInput(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            >
              <option value="">{t('Filter by Category')}</option>
              {categoryOptions.map((cat) => (
                <option key={cat.id} value={String(cat.id)}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={isFetching}
            className="flex items-center px-3 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-60 transition-colors"
          >
            {isFetching && <Loader2 className="h-4 w-4 me-1.5 animate-spin" />}
            {t('Search')}
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setAppliedSearch('');
              setCategoryInput('');
              setAppliedCategory('');
              setPage(1);
            }}
            className="flex items-center px-3 py-2 bg-gray-100 text-gray-700 rounded-md hover:bg-gray-200 transition-colors"
          >
            {t('Clear')}
          </button>
          <button
            type="button"
            onClick={() => {
              setCategoryInput('');
              setAppliedCategory('');
              setPage(1);
            }}
            className="flex items-center px-3 py-2 bg-red-100 text-red-700 rounded-md hover:bg-red-200 transition-colors"
          >
            <AlertTriangle className="h-4 w-4 me-2" />
            {t('Low Stock (')}{lowStockCount})
          </button>
        </form>
      </div>

      {/* Medicine List Table */}
      <div className="bg-white shadow rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Image')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Name')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Category')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Price')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Stock')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Expiry Date')}
                </th>
                <th className="px-6 py-3 text-start text-xs font-medium text-gray-500 uppercase tracking-wider">
                  {t('Actions')}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {medicines.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-6 py-12 text-center text-gray-500">
                    {t('No medicines found')}
                  </td>
                </tr>
              ) : (
                medicines.map((medicine) => (
                  <tr key={medicine.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap">
                      {medicine.imagePath ? (
                        <img
                          src={medicine.imagePath}
                          alt={medicine.name}
                          className="h-10 w-10 rounded object-cover"
                        />
                      ) : (
                        <div className="h-10 w-10 bg-gray-200 rounded flex items-center justify-center">
                          <Package className="h-5 w-5 text-gray-400" />
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-gray-900">{medicine.name}</div>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {medicine.deaSchedule && medicine.deaSchedule !== 'None' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800">
                            {t('DEA Sched')} {medicine.deaSchedule}
                          </span>
                        )}
                        {medicine.uaeClassification && medicine.uaeClassification !== 'OTC' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                            {t('UAE')} {medicine.uaeClassification}
                          </span>
                        )}
                        {medicine.isTaxable === false && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-green-100 text-green-800">
                            {t('Exempt')}
                          </span>
                        )}
                        {medicine.priceIncludesTax && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800">
                            {t('Tax-Inclusive')}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {medicine.category?.name || t('N/A')}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-900">
                      {format(medicine.price)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`text-sm font-medium ${
                        medicine.stock < 10 ? 'text-red-600' : 'text-gray-900'
                      }`}>
                        {medicine.stock}
                        {medicine.stock < 10 && t('(Low)')}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {medicine.expiryDate ? new Date(medicine.expiryDate).toLocaleDateString() : t('N/A')}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => openEditModal(medicine)}
                          className="text-blue-600 hover:text-blue-900"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            setSelectedMedicine(medicine);
                            setShowDeleteModal(true);
                          }}
                          className="text-red-600 hover:text-red-900"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <Pagination
          currentPage={page}
          totalPages={pagination.pages}
          totalRecords={pagination.total}
          pageSize={limit}
          onPageChange={setPage}
          onPerPageChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      </div>

      {/* Add / Edit Medicine Modal */}
      {showFormModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-lg font-bold text-gray-800">
                {editingMedicine ? t('Edit Medicine') : t('Add New Medicine')}
              </h3>
              <button onClick={closeFormModal} className="text-gray-400 hover:text-gray-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleFormSubmit} className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Name *')}</label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={t('e.g. Paracetamol 500mg')}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Category')}</label>
                <select
                  name="categoryId"
                  value={formData.categoryId}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">{t('Select category')}</option>
                  {categoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Manufacturer')}</label>
                <input
                  type="text"
                  name="manufacturer"
                  value={formData.manufacturer}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={t('e.g. MediLab')}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Price *')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  name="price"
                  value={formData.price}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Stock *')}</label>
                <input
                  type="number"
                  min="0"
                  name="stock"
                  value={formData.stock}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="0"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Expiry Date')}</label>
                <input
                  type="date"
                  name="expiryDate"
                  value={formData.expiryDate}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Regulatory Classifications */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('US DEA Schedule')}</label>
                <select
                  name="deaSchedule"
                  value={formData.deaSchedule}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="None">{t('None (Unscheduled / OTC / Non-Controlled)')}</option>
                  <option value="I">{t('Schedule I')}</option>
                  <option value="II">{t('Schedule II (e.g. Oxycodone, Adderall)')}</option>
                  <option value="III">{t('Schedule III (e.g. Ketamine, Suboxone)')}</option>
                  <option value="IV">{t('Schedule IV (e.g. Xanax, Valium)')}</option>
                  <option value="V">{t('Schedule V (e.g. Lyrica, Robitussin AC)')}</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('UAE Classification')}</label>
                <select
                  name="uaeClassification"
                  value={formData.uaeClassification}
                  onChange={handleFormChange}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="OTC">{t('OTC (Over the Counter)')}</option>
                  <option value="Pharmacist-Only">{t('Pharmacist-Only (Behind the counter)')}</option>
                  <option value="POM">{t('POM (Prescription Only Medicine)')}</option>
                  <option value="Controlled">{t('Controlled (e.g. Morphine, Fentanyl)')}</option>
                  <option value="Semi-Controlled">{t('Semi-Controlled (e.g. Pregabalin)')}</option>
                  <option value="Narcotic">{t('Narcotic')}</option>
                </select>
              </div>

              {/* Bulk Purchase -> Piece Selling Unit Conversion */}
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-blue-50/60 p-3 rounded-lg border border-blue-100">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">{t('Purchase Unit (Bulk)')}</label>
                  <select
                    name="purchaseUnit"
                    value={formData.purchaseUnit}
                    onChange={handleFormChange}
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Box">{t('Box')}</option>
                    <option value="Pack">{t('Pack')}</option>
                    <option value="Carton">{t('Carton')}</option>
                    <option value="Strip">{t('Strip')}</option>
                    <option value="Bottle">{t('Bottle')}</option>
                    <option value="Piece">{t('Piece')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">{t('Selling Unit (Piece)')}</label>
                  <select
                    name="baseUnit"
                    value={formData.baseUnit}
                    onChange={handleFormChange}
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Piece">{t('Piece')}</option>
                    <option value="Tablet">{t('Tablet')}</option>
                    <option value="Capsule">{t('Capsule')}</option>
                    <option value="Strip">{t('Strip')}</option>
                    <option value="Bottle">{t('Bottle')}</option>
                    <option value="Vial">{t('Vial')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">{t('Pieces per Pack')}</label>
                  <input
                    type="number"
                    name="unitsPerPack"
                    min="1"
                    step="1"
                    value={formData.unitsPerPack}
                    onChange={handleFormChange}
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                    placeholder="e.g. 10 or 100"
                  />
                </div>
              </div>

              {/* Tax Settings */}
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
                <div className="flex items-center">
                  <input
                    type="checkbox"
                    name="isTaxable"
                    checked={formData.isTaxable}
                    onChange={handleFormChange}
                    className="h-4 w-4 text-blue-600 border-gray-300 rounded"
                    id="isTaxable"
                  />
                  <label htmlFor="isTaxable" className="ms-2 text-xs font-semibold text-gray-700">
                    {t('VAT / Tax Applicable')}
                  </label>
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    name="priceIncludesTax"
                    checked={formData.priceIncludesTax}
                    disabled={!formData.isTaxable}
                    onChange={handleFormChange}
                    className="h-4 w-4 text-blue-600 border-gray-300 rounded disabled:opacity-50"
                    id="priceIncludesTax"
                  />
                  <label htmlFor="priceIncludesTax" className={`ms-2 text-xs font-semibold ${formData.isTaxable ? 'text-gray-700' : 'text-gray-400'}`}>
                    {t('VAT Inclusive (Unchecked = Exclusive)')}
                  </label>
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    name="requiresPrescription"
                    checked={formData.requiresPrescription}
                    onChange={handleFormChange}
                    className="h-4 w-4 text-blue-600 border-gray-300 rounded"
                    id="requiresPrescription"
                  />
                  <label htmlFor="requiresPrescription" className="ms-2 text-xs font-semibold text-gray-700">
                    {t('Requires Prescription')}
                  </label>
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  {t('Active Ingredients / Salt')} <span className="text-xs text-gray-400 font-normal">{t('(Used for Salt & AI Alternative Search)')}</span>
                </label>
                <input
                  type="text"
                  name="activeIngredients"
                  value={formData.activeIngredients}
                  onChange={handleFormChange}
                  placeholder={t('e.g. Amoxicillin 500 mg + Clavulanic Acid 125 mg')}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">{t('Description')}</label>
                <textarea
                  name="description"
                  value={formData.description}
                  onChange={handleFormChange}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={t('Optional description')}
                />
              </div>
              <div className="md:col-span-2 flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeFormModal}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isLoading}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {saveMutation.isLoading ? t('Saving...') : (editingMedicine ? t('Update Medicine') : t('Create Medicine'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Medicines Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                <h3 className="text-lg font-bold text-gray-900">{t('Import Medicines (Excel / CSV)')}</h3>
              </div>
              <button onClick={closeImportModal} className="text-gray-400 hover:text-gray-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleImportSubmit} className="p-6 space-y-5">
              {/* Step 1: Template Download */}
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-4">
                <p className="text-sm font-semibold text-blue-900 mb-1">
                  {t('Migrating from another pharmacy software?')}
                </p>
                <p className="text-xs text-blue-800 mb-3">
                  {t('Upload any Excel (.xlsx, .xls) or CSV file. Common columns like Name / Product Name, Salt / Generic, Category, Price / MRP, Cost / TP, Stock / Qty, Company / Manufacturer, and Expiry Date are recognized automatically. Missing categories are created for you.')}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate('xlsx')}
                    className="inline-flex items-center px-3 py-1.5 bg-white border border-blue-300 text-blue-700 rounded-md text-xs font-semibold hover:bg-blue-100 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5 me-1.5" />
                    {t('Download Excel Template (.xlsx)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate('csv')}
                    className="inline-flex items-center px-3 py-1.5 bg-white border border-blue-300 text-blue-700 rounded-md text-xs font-semibold hover:bg-blue-100 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5 me-1.5" />
                    {t('Download CSV Template (.csv)')}
                  </button>
                </div>
              </div>

              {/* Step 2: File Picker */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  {t('Select File (.xlsx, .xls, or .csv — max 10 MB)')}
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] || null);
                    setImportResult(null);
                  }}
                  className="block w-full text-sm text-gray-700 file:me-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 border border-gray-300 rounded-lg p-1.5"
                />
                {importFile && (
                  <p className="mt-1.5 text-xs text-gray-600">
                    {t('Selected')}: <span className="font-semibold">{importFile.name}</span> ({(importFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>

              {/* Step 3: Duplicate handling */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  {t('If a medicine with the same name already exists')}
                </label>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="upsert">{t('Update existing medicine & add new ones (Recommended)')}</option>
                  <option value="skip">{t('Skip existing medicines & only add new ones')}</option>
                </select>
              </div>

              {/* Import Result Summary */}
              {importResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                    <CheckCircle2 className="h-4 w-4" />
                    {t('Import Summary')}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="bg-white rounded p-2 border border-emerald-100">
                      <div className="text-gray-500">{t('Added')}</div>
                      <div className="text-base font-bold text-emerald-700">{importResult.created}</div>
                    </div>
                    <div className="bg-white rounded p-2 border border-emerald-100">
                      <div className="text-gray-500">{t('Updated')}</div>
                      <div className="text-base font-bold text-blue-700">{importResult.updated}</div>
                    </div>
                    <div className="bg-white rounded p-2 border border-emerald-100">
                      <div className="text-gray-500">{t('Skipped')}</div>
                      <div className="text-base font-bold text-amber-700">{importResult.skipped}</div>
                    </div>
                    <div className="bg-white rounded p-2 border border-emerald-100">
                      <div className="text-gray-500">{t('New Categories')}</div>
                      <div className="text-base font-bold text-purple-700">{importResult.categoriesCreated}</div>
                    </div>
                  </div>
                  {importResult.errors?.length > 0 && (
                    <div className="mt-2 max-h-32 overflow-y-auto rounded bg-white border border-red-200 p-2 text-xs text-red-700 space-y-1">
                      <div className="font-semibold">{t('Skipped Rows')}:</div>
                      {importResult.errors.map((err, idx) => (
                        <div key={idx}>
                          Row {err.row} ({err.name}): {err.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-gray-200">
                <button
                  type="button"
                  onClick={closeImportModal}
                  className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50"
                >
                  {importResult ? t('Done') : t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={importing || !importFile}
                  className="inline-flex items-center px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  {importing && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
                  {importing ? t('Importing...') : t('Start Import')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && selectedMedicine && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-bold text-gray-800 mb-4">{t('Confirm Delete')}</h3>
            <p className="text-gray-600 mb-6">
              {t('Are you sure you want to delete')} <strong>{selectedMedicine.name}</strong>{t('? This action cannot be undone.')}
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setShowDeleteModal(false);
                  setSelectedMedicine(null);
                }}
                className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
              >
                {t('Cancel')}
              </button>
              <button
                onClick={handleDelete}
                disabled={deleteMutation.isLoading}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {deleteMutation.isLoading ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
