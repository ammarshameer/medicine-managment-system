/**
 * Shared USA (DEA) & UAE (MOHAP/DHA/DOH) controlled-substance and prescription rules.
 *
 * Country-aware compliance:
 *  - USA:
 *      - Schedule I: Prohibited from retail pharmacy dispensing (always rejected).
 *      - Schedule II: Controlled (approved Rx required, 0 refills allowed, logged).
 *      - Schedules III–V: Controlled (approved Rx required, max 5 refills, logged).
 *  - UAE:
 *      - Narcotic & Controlled: Controlled (approved Rx required, 0 refills, 3-day validity, logged).
 *      - Semi-Controlled: Controlled (approved Rx required, logged).
 *      - POM: Prescription-Only Medicine (approved Rx required, not narcotic-ledgered).
 */

const CONTROLLED_ACTIONS = ['Dispensed', 'Received', 'Adjusted', 'Destroyed', 'Reversed'];
const USA_DISPENSABLE_SCHEDULES = new Set(['II', 'SCHEDULE II', 'III', 'SCHEDULE III', 'IV', 'SCHEDULE IV', 'V', 'SCHEDULE V']);
const USA_SCHEDULE_I = new Set(['I', 'SCHEDULE I']);
const USA_NO_REFILL_SCHEDULES = new Set(['II', 'SCHEDULE II']);
const UAE_CONTROLLED_CLASSES = new Set(['controlled', 'narcotic', 'semi-controlled']);
const UAE_STRICT_CONTROLLED_CLASSES = new Set(['controlled', 'narcotic']);
const UAE_CONTROLLED_VALIDITY_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

function normalizeCountry(country) {
  const value = String(country || '').trim().toUpperCase();
  if (['USA', 'US', 'UNITED STATES', 'UNITED STATES OF AMERICA'].includes(value)) return 'USA';
  if (['UAE', 'AE', 'UNITED ARAB EMIRATES'].includes(value)) return 'UAE';
  return value;
}

function getNormalizedDeaSchedule(medicine = {}) {
  return String(medicine.DEASchedule || medicine.deaSchedule || 'None').trim().toUpperCase();
}

function getNormalizedUaeClass(medicine = {}) {
  return String(medicine.UAEClassification || medicine.uaeClassification || 'OTC').trim().toLowerCase();
}

function isProhibitedMedicine(medicine = {}, country) {
  const rule = normalizeCountry(country);
  if (rule === 'USA') {
    return USA_SCHEDULE_I.has(getNormalizedDeaSchedule(medicine));
  }
  return false;
}

function isControlledMedicine(medicine = {}, country) {
  const rule = normalizeCountry(country);
  if (rule === 'USA') {
    return USA_DISPENSABLE_SCHEDULES.has(getNormalizedDeaSchedule(medicine));
  }
  if (rule === 'UAE') {
    return UAE_CONTROLLED_CLASSES.has(getNormalizedUaeClass(medicine));
  }
  return false;
}

function requiresPrescriptionByCountry(medicine = {}, country) {
  if (medicine.RequiresPrescription || medicine.requiresPrescription) return true;
  if (isControlledMedicine(medicine, country)) return true;
  if (normalizeCountry(country) === 'UAE' && getNormalizedUaeClass(medicine) === 'pom') {
    return true;
  }
  return false;
}

/** Build the INSERT for a controlled-substance ledger entry (works with a pool or a transaction). */
function buildControlledLogInsert({
  businessId,
  medicineId,
  orderId = null,
  prescriptionId = null,
  action,
  quantity,
  performedBy,
  notes = null
}) {
  if (!CONTROLLED_ACTIONS.includes(action)) {
    throw new Error(`Invalid controlled substance action: ${action}`);
  }
  return {
    sql: `INSERT INTO ControlledSubstanceLog
          (BusinessId, MedicineId, OrderId, PrescriptionId, Action, Quantity, PerformedBy, Notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      businessId,
      medicineId,
      orderId || null,
      prescriptionId || null,
      action,
      quantity,
      performedBy,
      notes
    ]
  };
}

async function insertControlledLog(query, entry) {
  const { sql, params } = buildControlledLogInsert(entry);
  return query(sql, params);
}

/**
 * Validate a prescription for a controlled-substance or Rx-required sale,
 * including ownership, approval status, expiration window, and refill limits.
 */
async function validateControlledPrescription(
  query,
  { prescriptionId, businessId, customerUserId, medicineName, medicine = null, country = null }
) {
  if (!prescriptionId) {
    return {
      ok: false,
      status: 400,
      message: `Controlled medicine "${medicineName || 'selected item'}" requires an approved prescriptionId`
    };
  }

  const id = Number.parseInt(prescriptionId, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, message: 'A valid prescriptionId is required for controlled medicines' };
  }

  if (!customerUserId) {
    return {
      ok: false,
      status: 400,
      message: 'A customer (userId) or an approved prescription identifying the customer is required for controlled medicines'
    };
  }

  const prescriptions = await query(
    `SELECT PrescriptionId, UserId, Status, ExpiresAt, MaxRefills, RefillsUsed, ApprovedAt
     FROM Prescriptions
     WHERE PrescriptionId = ? AND BusinessId = ?`,
    [id, businessId]
  );

  if (prescriptions.length === 0) {
    return { ok: false, status: 400, message: 'Prescription not found in this business' };
  }

  const prescription = prescriptions[0];
  if (Number(prescription.UserId) !== Number(customerUserId)) {
    return { ok: false, status: 400, message: 'Prescription does not belong to the ordering customer' };
  }
  if (prescription.Status !== 'Approved') {
    return { ok: false, status: 400, message: 'Prescription must be approved before dispensing controlled medicines' };
  }

  // Expiry check (explicit ExpiresAt)
  const now = Date.now();
  if (prescription.ExpiresAt && new Date(prescription.ExpiresAt).getTime() < now) {
    return { ok: false, status: 400, message: 'Prescription has expired and cannot be dispensed' };
  }

  const rule = normalizeCountry(country);
  const refillsUsed = Number(prescription.RefillsUsed) || 0;
  const maxRefills = Math.max(0, Number(prescription.MaxRefills) || 0);

  if (rule === 'USA' && medicine) {
    const sched = getNormalizedDeaSchedule(medicine);
    if (USA_NO_REFILL_SCHEDULES.has(sched) && refillsUsed >= 1) {
      return {
        ok: false,
        status: 400,
        message: 'DEA Schedule II prescriptions cannot be refilled; a new prescription is required'
      };
    }
    if (USA_DISPENSABLE_SCHEDULES.has(sched) && !USA_NO_REFILL_SCHEDULES.has(sched)) {
      const effectiveMaxFills = Math.min(maxRefills, 5) + 1; // initial fill + up to 5 refills
      if (refillsUsed >= effectiveMaxFills) {
        return {
          ok: false,
          status: 400,
          message: 'Prescription has no remaining refills (DEA Schedules III-V allow at most 5 refills)'
        };
      }
    }
  } else if (rule === 'UAE' && medicine) {
    const uaeClass = getNormalizedUaeClass(medicine);
    if (UAE_STRICT_CONTROLLED_CLASSES.has(uaeClass)) {
      if (refillsUsed >= 1) {
        return {
          ok: false,
          status: 400,
          message: 'UAE Controlled/Narcotic prescriptions cannot be refilled; a new prescription is required'
        };
      }
      if (!prescription.ExpiresAt && prescription.ApprovedAt) {
        const ageMs = now - new Date(prescription.ApprovedAt).getTime();
        if (ageMs > UAE_CONTROLLED_VALIDITY_MS) {
          return {
            ok: false,
            status: 400,
            message: 'UAE Controlled/Narcotic prescription expired (exceeded 3-day validity window)'
          };
        }
      }
    } else if (refillsUsed >= maxRefills + 1) {
      return { ok: false, status: 400, message: 'Prescription has no remaining refills' };
    }
  } else if (refillsUsed >= maxRefills + 1) {
    return { ok: false, status: 400, message: 'Prescription has no remaining refills' };
  }

  return { ok: true, prescriptionId: id };
}

async function incrementPrescriptionUse(query, prescriptionId) {
  if (!prescriptionId) return;
  await query(
    'UPDATE Prescriptions SET RefillsUsed = RefillsUsed + 1 WHERE PrescriptionId = ?',
    [prescriptionId]
  );
}

async function decrementPrescriptionUse(query, prescriptionId) {
  if (!prescriptionId) return;
  await query(
    'UPDATE Prescriptions SET RefillsUsed = GREATEST(RefillsUsed - 1, 0) WHERE PrescriptionId = ?',
    [prescriptionId]
  );
}

/**
 * Reverse Dispensed ledger rows for an order that is cancelled/voided.
 * The original Dispensed row is kept for audit integrity and an explicit
 * 'Reversed' row is written for every dispensed line.
 */
async function reverseDispensedLogs(query, { businessId, orderId, performedBy, reason }) {
  const dispensed = await query(
    `SELECT LogId, MedicineId, Quantity, PrescriptionId
     FROM ControlledSubstanceLog
     WHERE BusinessId = ? AND OrderId = ? AND Action = 'Dispensed'`,
    [businessId, orderId]
  );

  const reversedPrescriptions = new Set();
  for (const row of dispensed) {
    await insertControlledLog(query, {
      businessId,
      medicineId: row.MedicineId,
      orderId,
      prescriptionId: row.PrescriptionId,
      action: 'Reversed',
      quantity: Math.abs(Number(row.Quantity) || 0),
      performedBy,
      notes: `Reversed Dispensed entry - ${reason}`
    });
    if (row.PrescriptionId) reversedPrescriptions.add(row.PrescriptionId);
  }

  for (const rxId of reversedPrescriptions) {
    await decrementPrescriptionUse(query, rxId);
  }

  return dispensed.length;
}

module.exports = {
  CONTROLLED_ACTIONS,
  normalizeCountry,
  isProhibitedMedicine,
  isControlledMedicine,
  requiresPrescriptionByCountry,
  buildControlledLogInsert,
  insertControlledLog,
  validateControlledPrescription,
  incrementPrescriptionUse,
  decrementPrescriptionUse,
  reverseDispensedLogs
};
