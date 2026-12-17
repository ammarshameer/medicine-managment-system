/**
 * IndexedDB offline store & sync engine for Pharmacy POS.
 *
 * Scoped deliberately to what is needed to create OTC POS orders offline:
 * - catalog store: medicines, categories, customers snapshot per businessId
 * - outbox store: queued POS orders with idempotency key (clientRef) & OFF-XXXXXX temp number
 *
 * Controlled substances & prescription-required medicines are strictly blocked offline
 * so USA DEA & UAE MOHAP/DHA compliance checks always run live against the server.
 */

const DB_NAME = 'mms_offline_pos_v1';
const DB_VERSION = 1;
const STORE_CATALOG = 'catalog';
const STORE_OUTBOX = 'outbox';
export const OFFLINE_QUEUE_EVENT = 'mms-offline-queue-changed';

const CONTROLLED_DEA_SCHEDULES = new Set(['I', 'II', 'III', 'IV', 'V', 'SCHEDULE I', 'SCHEDULE II', 'SCHEDULE III', 'SCHEDULE IV', 'SCHEDULE V']);
const BLOCKED_UAE_CLASSES = new Set(['controlled', 'narcotic', 'semi-controlled', 'pom']);

let dbPromise = null;

function openDb() {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('IndexedDB is not available'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        db.createObjectStore(STORE_CATALOG, { keyPath: 'businessId' });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const outbox = db.createObjectStore(STORE_OUTBOX, { keyPath: 'clientRef' });
        outbox.createIndex('by_business', 'businessId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });

  return dbPromise;
}

function notifyQueueChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

export function generateClientRef() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `off-${Date.now().toString(36)}-${rand}`;
}

export function generateTempOrderNumber() {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `OFF-${rand}`;
}

/**
 * Pharmacy compliance gate: returns true if a medicine CANNOT be sold offline.
 * Controlled / narcotic / DEA scheduled / UAE POM & Semi-Controlled / Rx-required
 * medicines must be verified online against live prescriptions and ledger.
 */
export function isOfflineBlockedMedicine(med = {}) {
  if (!med) return false;
  if (med.requiresPrescription || med.RequiresPrescription) return true;
  const dea = String(med.deaSchedule || med.DEASchedule || 'None').trim().toUpperCase();
  if (CONTROLLED_DEA_SCHEDULES.has(dea)) return true;
  const uae = String(med.uaeClassification || med.UAEClassification || 'OTC').trim().toLowerCase();
  if (BLOCKED_UAE_CLASSES.has(uae)) return true;
  return false;
}

export async function savePosCatalog(businessId, partial) {
  if (!businessId) return;
  try {
    const db = await openDb();
    const existing = await loadPosCatalog(businessId);
    const merged = {
      businessId: String(businessId),
      medicines: partial.medicines !== undefined ? partial.medicines : (existing?.medicines || []),
      categories: partial.categories !== undefined ? partial.categories : (existing?.categories || []),
      customers: partial.customers !== undefined ? partial.customers : (existing?.customers || []),
      cachedAt: new Date().toISOString()
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG, 'readwrite');
      tx.objectStore(STORE_CATALOG).put(merged);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Offline catalog cache save skipped:', err?.message);
  }
}

export async function loadPosCatalog(businessId) {
  if (!businessId) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CATALOG, 'readonly');
      const req = tx.objectStore(STORE_CATALOG).get(String(businessId));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function queueOfflineOrder({ businessId, payload, summary }) {
  const db = await openDb();
  const clientRef = payload.clientRef || generateClientRef();
  const tempNumber = generateTempOrderNumber();
  const entry = {
    clientRef,
    businessId: String(businessId),
    tempNumber,
    payload: { ...payload, clientRef },
    summary,
    status: 'PENDING',
    attempts: 0,
    lastError: null,
    createdAt: new Date().toISOString()
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyQueueChanged();
  return entry;
}

export async function listOfflineOrders(businessId) {
  try {
    const db = await openDb();
    const all = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_OUTBOX, 'readonly');
      const store = tx.objectStore(STORE_OUTBOX);
      const req = businessId
        ? store.index('by_business').getAll(String(businessId))
        : store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return all.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  } catch {
    return [];
  }
}

export async function countOfflineOrders(businessId) {
  const list = await listOfflineOrders(businessId);
  return list.length;
}

export async function updateOfflineOrder(clientRef, patch) {
  const db = await openDb();
  const current = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    const req = tx.objectStore(STORE_OUTBOX).get(clientRef);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  if (!current) return null;
  const updated = { ...current, ...patch };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyQueueChanged();
  return updated;
}

export async function removeOfflineOrder(clientRef) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(clientRef);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyQueueChanged();
}

/**
 * Subtract queued offline order quantities from displayed medicine stock so
 * cashiers cannot oversell while offline.
 */
export function applyPendingOutboxStock(medicines = [], pendingOrders = []) {
  if (!pendingOrders || pendingOrders.length === 0) return medicines;
  const reserved = new Map();
  for (const entry of pendingOrders) {
    if (entry.status === 'FAILED') continue;
    for (const item of entry.payload?.items || []) {
      const id = item.medicineId;
      reserved.set(id, (reserved.get(id) || 0) + (parseInt(item.quantity, 10) || 0));
    }
  }
  if (reserved.size === 0) return medicines;
  return medicines.map((med) => {
    const used = reserved.get(med.id) || 0;
    if (!used) return med;
    return { ...med, stock: Math.max(0, (parseInt(med.stock, 10) || 0) - used) };
  });
}

let syncInFlight = false;

/**
 * Replay queued offline orders sequentially against POST /api/orders/pos.
 * Uses clientRef for idempotency so retries never duplicate a sale.
 */
export async function syncOfflineOutbox(businessId, axiosClient) {
  if (syncInFlight) return { synced: 0, failed: 0, remaining: await countOfflineOrders(businessId) };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0, remaining: await countOfflineOrders(businessId) };
  }

  syncInFlight = true;
  let synced = 0;
  let failed = 0;
  try {
    const entries = await listOfflineOrders(businessId);
    for (const entry of entries) {
      await updateOfflineOrder(entry.clientRef, { status: 'SYNCING', attempts: (entry.attempts || 0) + 1 });
      try {
        await axiosClient.post('/api/orders/pos', entry.payload);
        await removeOfflineOrder(entry.clientRef);
        synced += 1;
      } catch (err) {
        const httpStatus = err?.response?.status;
        if (!httpStatus) {
          // Still offline / network unreachable: keep PENDING and stop loop
          await updateOfflineOrder(entry.clientRef, {
            status: 'PENDING',
            lastError: 'Network unavailable — will retry automatically'
          });
          break;
        }
        // Server rejected with 4xx/5xx (e.g., insufficient stock or validation)
        const msg = err?.response?.data?.message || err.message || `HTTP ${httpStatus}`;
        await updateOfflineOrder(entry.clientRef, {
          status: httpStatus >= 500 ? 'PENDING' : 'FAILED',
          lastError: msg
        });
        failed += 1;
      }
    }
    const remaining = await countOfflineOrders(businessId);
    return { synced, failed, remaining };
  } finally {
    syncInFlight = false;
  }
}

export function isNetworkOfflineError(error) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!error) return false;
  return !error.response && (error.code === 'ERR_NETWORK' || /network error/i.test(error.message || ''));
}

