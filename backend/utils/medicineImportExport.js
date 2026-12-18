const XLSX = require('xlsx');

const EXPORT_COLUMNS = [
  { key: 'name', header: 'Name' },
  { key: 'activeIngredients', header: 'ActiveIngredients' },
  { key: 'category', header: 'Category' },
  { key: 'price', header: 'Price' },
  { key: 'tradePrice', header: 'TradePrice' },
  { key: 'stock', header: 'Stock' },
  { key: 'purchaseUnit', header: 'PurchaseUnit' },
  { key: 'baseUnit', header: 'BaseUnit' },
  { key: 'unitsPerPack', header: 'UnitsPerPack' },
  { key: 'expiryDate', header: 'ExpiryDate' },
  { key: 'manufacturer', header: 'Manufacturer' },
  { key: 'requiresPrescription', header: 'RequiresPrescription' },
  { key: 'deaSchedule', header: 'DEASchedule' },
  { key: 'uaeClassification', header: 'UAEClassification' },
  { key: 'isTaxable', header: 'IsTaxable' },
  { key: 'priceIncludesTax', header: 'PriceIncludesTax' },
  { key: 'description', header: 'Description' }
];

const HEADER_ALIASES = {
  name: ['name', 'medicinename', 'productname', 'itemname', 'item', 'product', 'medicine', 'title', 'drugname'],
  activeIngredients: ['activeingredients', 'salt', 'salts', 'generic', 'genericname', 'formula', 'composition', 'ingredients'],
  category: ['category', 'categoryname', 'group', 'department', 'class'],
  price: ['price', 'mrp', 'retailprice', 'saleprice', 'sellingprice', 'unitprice', 'rate'],
  tradePrice: ['tradeprice', 'tp', 'cost', 'costprice', 'purchaseprice', 'buyprice', 'wholesaleprice', 'averagecost'],
  stock: ['stock', 'qty', 'quantity', 'available', 'onhand', 'stockqty', 'currentstock', 'balance'],
  purchaseUnit: ['purchaseunit', 'packunit', 'unit'],
  baseUnit: ['baseunit', 'sellunit', 'dispenseunit'],
  unitsPerPack: ['unitsperpack', 'packsize', 'piecesperpack', 'conversion', 'packqty'],
  expiryDate: ['expirydate', 'expiry', 'expdate', 'exp', 'expirationdate'],
  manufacturer: ['manufacturer', 'company', 'brand', 'mfg', 'maker'],
  requiresPrescription: ['requiresprescription', 'rx', 'prescription', 'isrx', 'rxrequired'],
  deaSchedule: ['deaschedule', 'schedule', 'dea'],
  uaeClassification: ['uaeclassification', 'classification', 'uaeclass'],
  isTaxable: ['istaxable', 'taxable', 'vatapplicable', 'tax'],
  priceIncludesTax: ['priceincludestax', 'taxinclusive', 'vatinclusive', 'inclusivetax'],
  description: ['description', 'notes', 'details', 'remarks']
};

const VALID_DEA = new Set(['None', 'II', 'III', 'IV', 'V']);
const VALID_UAE = new Set(['OTC', 'POM', 'Controlled', 'Narcotic']);

function normalizeKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function pickField(normalizedRow, fieldName) {
  const aliases = HEADER_ALIASES[fieldName] || [fieldName];
  for (const alias of aliases) {
    if (normalizedRow[alias] !== undefined && normalizedRow[alias] !== null && String(normalizedRow[alias]).trim() !== '') {
      return normalizedRow[alias];
    }
  }
  return undefined;
}

function parseBool(val, defaultVal = false) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val).trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'rx', 'on'].includes(s)) return true;
  if (['false', 'no', 'n', '0', 'otc', 'off'].includes(s)) return false;
  return defaultVal;
}

function parseNumber(val, fallback = null) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function parseDate(val) {
  if (val === undefined || val === null || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  // Match YYYY-MM-DD
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(str)) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  // Match DD/MM/YYYY or MM/DD/YYYY
  const slash = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slash) {
    let [, a, b, y] = slash;
    if (y.length === 2) y = `20${y}`;
    const numA = parseInt(a, 10);
    const numB = parseInt(b, 10);
    const month = numA > 12 ? numB : numA;
    const day = numA > 12 ? numA : numB;
    const d = new Date(Date.UTC(parseInt(y, 10), month - 1, day));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function formatDateCell(val) {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).slice(0, 10);
}

function buildWorkbookBuffer(rows, format = 'xlsx', sheetName = 'Medicines') {
  const sheetRows = rows.map((row) => {
    const out = {};
    for (const col of EXPORT_COLUMNS) {
      out[col.header] = row[col.key] ?? '';
    }
    return out;
  });

  const worksheet = XLSX.utils.json_to_sheet(sheetRows, {
    header: EXPORT_COLUMNS.map((c) => c.header)
  });

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    return Buffer.from('\uFEFF' + csv, 'utf8');
  }

  // Auto-size columns slightly for clean Excel opening
  worksheet['!cols'] = EXPORT_COLUMNS.map((c) => ({
    wch: Math.max(c.header.length + 2, c.key === 'name' || c.key === 'activeIngredients' ? 28 : 15)
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function buildTemplateBuffer(format = 'xlsx') {
  const sampleRows = [
    {
      name: 'Panadol Extra 500mg 24s',
      activeIngredients: 'Paracetamol 500mg + Caffeine 65mg',
      category: 'Pain Relief',
      price: 250,
      tradePrice: 200,
      stock: 100,
      purchaseUnit: 'Box',
      baseUnit: 'Piece',
      unitsPerPack: 24,
      expiryDate: '2027-12-31',
      manufacturer: 'GSK',
      requiresPrescription: 'No',
      deaSchedule: 'None',
      uaeClassification: 'OTC',
      isTaxable: 'Yes',
      priceIncludesTax: 'No',
      description: 'Fast effective pain & fever relief'
    },
    {
      name: 'Augmentin 625mg Tabs 14s',
      activeIngredients: 'Amoxicillin 500mg + Clavulanic Acid 125mg',
      category: 'Antibiotics',
      price: 580,
      tradePrice: 465,
      stock: 60,
      purchaseUnit: 'Box',
      baseUnit: 'Piece',
      unitsPerPack: 14,
      expiryDate: '2027-08-15',
      manufacturer: 'GSK',
      requiresPrescription: 'Yes',
      deaSchedule: 'None',
      uaeClassification: 'POM',
      isTaxable: 'Yes',
      priceIncludesTax: 'No',
      description: 'Broad-spectrum antibiotic'
    }
  ];

  return buildWorkbookBuffer(sampleRows, format, 'Medicines Template');
}

function parseImportBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return [];
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  return rawRows.map((raw, idx) => {
    const normalized = {};
    for (const [k, v] of Object.entries(raw)) {
      const nk = normalizeKey(k);
      if (nk) normalized[nk] = v;
    }

    const nameRaw = pickField(normalized, 'name');
    const name = nameRaw !== undefined ? String(nameRaw).trim() : '';
    const price = parseNumber(pickField(normalized, 'price'), null);
    const tradePrice = parseNumber(pickField(normalized, 'tradePrice'), null);
    const stockNum = parseNumber(pickField(normalized, 'stock'), 0);
    const stock = stockNum !== null ? Math.max(0, Math.round(stockNum)) : 0;
    const unitsPerPackNum = parseNumber(pickField(normalized, 'unitsPerPack'), 1);
    const unitsPerPack = Math.max(1, Math.round(unitsPerPackNum || 1));

    const deaRaw = String(pickField(normalized, 'deaSchedule') || 'None').trim();
    const deaSchedule = VALID_DEA.has(deaRaw) ? deaRaw : 'None';

    const uaeRaw = String(pickField(normalized, 'uaeClassification') || 'OTC').trim();
    const uaeMatch = Array.from(VALID_UAE).find((v) => v.toLowerCase() === uaeRaw.toLowerCase());
    const uaeClassification = uaeMatch || 'OTC';

    const isTaxable = parseBool(pickField(normalized, 'isTaxable'), true);
    const priceIncludesTax = isTaxable ? parseBool(pickField(normalized, 'priceIncludesTax'), false) : false;

    return {
      rowNumber: idx + 2, // 1-based + header row
      name,
      activeIngredients: String(pickField(normalized, 'activeIngredients') || '').trim() || null,
      categoryName: String(pickField(normalized, 'category') || '').trim() || null,
      price,
      tradePrice: tradePrice !== null && tradePrice >= 0 ? tradePrice : null,
      stock,
      purchaseUnit: String(pickField(normalized, 'purchaseUnit') || 'Box').trim() || 'Box',
      baseUnit: String(pickField(normalized, 'baseUnit') || 'Piece').trim() || 'Piece',
      unitsPerPack,
      expiryDate: parseDate(pickField(normalized, 'expiryDate')),
      manufacturer: String(pickField(normalized, 'manufacturer') || '').trim() || null,
      requiresPrescription: parseBool(pickField(normalized, 'requiresPrescription'), uaeClassification !== 'OTC'),
      deaSchedule,
      uaeClassification,
      isTaxable,
      priceIncludesTax,
      description: String(pickField(normalized, 'description') || '').trim() || null
    };
  });
}

module.exports = {
  EXPORT_COLUMNS,
  formatDateCell,
  buildWorkbookBuffer,
  buildTemplateBuffer,
  parseImportBuffer
};

