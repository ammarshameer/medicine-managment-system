const express = require('express');
const { body, validationResult } = require('express-validator');
const { query: dbQuery, pool } = require('../config/database');
const { authenticateToken, requireTenant, requireMenuAccess } = require('../middleware/auth');
const { calculateOrderTax } = require('../utils/taxEngine');
const { isProhibitedMedicine } = require('../utils/controlledDrugs');

const router = express.Router();

// Accessible to BUSINESS_OWNER (when Super Admin enabled 'distribution'), platform admins,
// or STAFF explicitly granted 'distribution' by the Business Owner.
router.use(authenticateToken, requireTenant, requireMenuAccess('distribution'));

/**
 * GET /api/distribution/batches
 * List all medicine batches ordered by FEFO (ExpiryDate ASC) with expiry health status.
 */
router.get('/batches', async (req, res) => {
  try {
    const businessId = req.user.businessId;
    const medicineId = req.query.medicineId ? parseInt(req.query.medicineId, 10) : null;
    const onlyInStock = req.query.inStock === 'true';

    let where = 'WHERE b.BusinessId = ?';
    const params = [businessId];
    if (medicineId) {
      where += ' AND b.MedicineId = ?';
      params.push(medicineId);
    }
    if (onlyInStock) {
      where += ' AND b.QuantityRemaining > 0';
    }

    const rows = await dbQuery(
      `SELECT b.BatchId, b.MedicineId, b.BatchNumber, b.ExpiryDate, b.QuantityReceived,
              b.QuantityRemaining, b.UnitCost, b.PurchaseOrderId, b.CreatedAt,
              m.Name AS MedicineName, m.BaseUnit, m.PurchaseUnit, m.UnitsPerPack, m.Price, m.TradePrice
       FROM MedicineBatches b
       JOIN Medicines m ON b.MedicineId = m.MedicineId
       ${where}
       ORDER BY b.ExpiryDate ASC, b.BatchId ASC`,
      params
    );

    const now = Date.now();
    const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;

    res.json({
      success: true,
      data: {
        batches: rows.map((r) => {
          const expMs = new Date(r.ExpiryDate).getTime();
          let expiryStatus = 'Good';
          if (expMs < now) expiryStatus = 'Expired';
          else if (expMs - now <= ninetyDaysMs) expiryStatus = 'Near-Expiry';
          return {
            id: r.BatchId,
            medicineId: r.MedicineId,
            medicineName: r.MedicineName,
            baseUnit: r.BaseUnit || 'Piece',
            batchNumber: r.BatchNumber,
            expiryDate: r.ExpiryDate,
            expiryStatus,
            quantityReceived: r.QuantityReceived,
            quantityRemaining: r.QuantityRemaining,
            unitCost: parseFloat(r.UnitCost) || 0,
            purchaseOrderId: r.PurchaseOrderId,
            createdAt: r.CreatedAt
          };
        })
      }
    });
  } catch (error) {
    console.error('Get batches error:', error);
    res.status(500).json({ success: false, message: 'Failed to load batches' });
  }
});

/**
 * POST /api/distribution/batches
 * Manually add a batch (opening stock / direct stock-in) and increment Medicines.Stock.
 */
router.post('/batches', [
  body('medicineId').isInt({ min: 1 }).withMessage('Valid medicineId is required'),
  body('batchNumber').trim().isLength({ min: 1, max: 60 }).withMessage('Batch number is required'),
  body('expiryDate').isISO8601().withMessage('Valid expiry date is required'),
  body('quantity').isInt({ min: 1 }).withMessage('Quantity (in pieces) must be at least 1'),
  body('unitCost').optional().isFloat({ min: 0 })
], async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }

    const businessId = req.user.businessId;
    const { medicineId, batchNumber, expiryDate, quantity, unitCost = 0 } = req.body;
    const cleanExpiry = String(expiryDate).slice(0, 10);
    const qty = parseInt(quantity, 10);
    const cost = parseFloat(unitCost) || 0;

    await connection.beginTransaction();

    const [meds] = await connection.query(
      'SELECT MedicineId, Stock, AverageCost FROM Medicines WHERE MedicineId = ? AND BusinessId = ? FOR UPDATE',
      [medicineId, businessId]
    );
    if (meds.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ success: false, message: 'Medicine not found in this business' });
    }

    const [batchRes] = await connection.query(
      `INSERT INTO MedicineBatches (BusinessId, MedicineId, BatchNumber, ExpiryDate, QuantityReceived, QuantityRemaining, UnitCost)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [businessId, medicineId, batchNumber.trim(), cleanExpiry, qty, qty, cost]
    );

    const oldStock = parseInt(meds[0].Stock, 10) || 0;
    const oldAvg = parseFloat(meds[0].AverageCost) || 0;
    const newStock = oldStock + qty;
    const newAvg = cost > 0 && newStock > 0
      ? Math.round((((oldStock * oldAvg) + (qty * cost)) / newStock) * 100) / 100
      : oldAvg;

    await connection.query(
      'UPDATE Medicines SET Stock = ?, AverageCost = ? WHERE MedicineId = ? AND BusinessId = ?',
      [newStock, newAvg, medicineId, businessId]
    );

    await connection.query(
      `INSERT INTO InventoryTransactions (BusinessId, MedicineId, TransactionType, Quantity, PreviousStock, NewStock, Reason, PerformedBy)
       VALUES (?, ?, 'Stock In', ?, ?, ?, ?, ?)`,
      [businessId, medicineId, qty, oldStock, newStock, `Batch ${batchNumber.trim()} (Exp: ${cleanExpiry})`, req.user.UserId]
    );

    await connection.commit();
    connection.release();

    res.status(201).json({
      success: true,
      message: 'Batch added successfully',
      data: {
        batchId: batchRes.insertId,
        medicineId: parseInt(medicineId, 10),
        batchNumber: batchNumber.trim(),
        expiryDate: cleanExpiry,
        quantityRemaining: qty,
        newMedicineStock: newStock
      }
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Create batch error:', error);
    res.status(500).json({ success: false, message: 'Failed to create batch' });
  }
});

/**
 * GET /api/distribution/accounts
 * List B2B customer accounts with credit limits, credit days, and current balances.
 */
router.get('/accounts', async (req, res) => {
  try {
    const businessId = req.user.businessId;
    const rows = await dbQuery(
      `SELECT UserId, Name, Email, Phone, CreditLimit, CreditDays, CurrentBalance, IsActive
       FROM Users
       WHERE BusinessId = ? AND Role = 'CUSTOMER'
       ORDER BY CurrentBalance DESC, Name ASC`,
      [businessId]
    );

    res.json({
      success: true,
      data: {
        accounts: rows.map((u) => {
          const creditLimit = parseFloat(u.CreditLimit) || 0;
          const currentBalance = parseFloat(u.CurrentBalance) || 0;
          return {
            userId: u.UserId,
            name: u.Name,
            email: u.Email,
            phone: u.Phone,
            creditLimit,
            creditDays: parseInt(u.CreditDays, 10) || 0,
            currentBalance,
            availableCredit: creditLimit > 0 ? Math.max(0, Math.round((creditLimit - currentBalance) * 100) / 100) : null,
            isActive: Boolean(u.IsActive)
          };
        })
      }
    });
  } catch (error) {
    console.error('Get distribution accounts error:', error);
    res.status(500).json({ success: false, message: 'Failed to load customer accounts' });
  }
});

/**
 * PUT /api/distribution/accounts/:userId/credit-terms
 * Update B2B customer's credit limit & credit days.
 */
router.put('/accounts/:userId/credit-terms', [
  body('creditLimit').isFloat({ min: 0 }).withMessage('Credit limit must be non-negative'),
  body('creditDays').isInt({ min: 0, max: 365 }).withMessage('Credit days must be 0-365')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }
    const businessId = req.user.businessId;
    const userId = parseInt(req.params.userId, 10);
    const { creditLimit, creditDays } = req.body;

    const existing = await dbQuery(
      "SELECT UserId FROM Users WHERE UserId = ? AND BusinessId = ? AND Role = 'CUSTOMER'",
      [userId, businessId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found' });
    }

    await dbQuery(
      'UPDATE Users SET CreditLimit = ?, CreditDays = ? WHERE UserId = ? AND BusinessId = ?',
      [parseFloat(creditLimit) || 0, parseInt(creditDays, 10) || 0, userId, businessId]
    );

    res.json({ success: true, message: 'Credit terms updated successfully' });
  } catch (error) {
    console.error('Update credit terms error:', error);
    res.status(500).json({ success: false, message: 'Failed to update credit terms' });
  }
});

/**
 * GET /api/distribution/accounts/:userId/ledger
 * Get full debit/credit statement for a B2B customer.
 */
router.get('/accounts/:userId/ledger', async (req, res) => {
  try {
    const businessId = req.user.businessId;
    const userId = parseInt(req.params.userId, 10);

    const users = await dbQuery(
      "SELECT UserId, Name, Email, Phone, CreditLimit, CreditDays, CurrentBalance FROM Users WHERE UserId = ? AND BusinessId = ? AND Role = 'CUSTOMER'",
      [userId, businessId]
    );
    if (users.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer account not found' });
    }

    const entries = await dbQuery(
      `SELECT l.LedgerId, l.OrderId, l.EntryType, l.Debit, l.Credit, l.BalanceAfter,
              l.PaymentMethod, l.ReferenceNo, l.Notes, l.CreatedAt, u.Name AS CreatedByName
       FROM CustomerLedger l
       LEFT JOIN Users u ON l.CreatedBy = u.UserId
       WHERE l.BusinessId = ? AND l.UserId = ?
       ORDER BY l.LedgerId DESC
       LIMIT 200`,
      [businessId, userId]
    );

    res.json({
      success: true,
      data: {
        customer: {
          userId: users[0].UserId,
          name: users[0].Name,
          email: users[0].Email,
          phone: users[0].Phone,
          creditLimit: parseFloat(users[0].CreditLimit) || 0,
          creditDays: parseInt(users[0].CreditDays, 10) || 0,
          currentBalance: parseFloat(users[0].CurrentBalance) || 0
        },
        entries: entries.map((e) => ({
          id: e.LedgerId,
          orderId: e.OrderId,
          entryType: e.EntryType,
          debit: parseFloat(e.Debit) || 0,
          credit: parseFloat(e.Credit) || 0,
          balanceAfter: parseFloat(e.BalanceAfter) || 0,
          paymentMethod: e.PaymentMethod,
          referenceNo: e.ReferenceNo,
          notes: e.Notes,
          createdBy: e.CreatedByName,
          createdAt: e.CreatedAt
        }))
      }
    });
  } catch (error) {
    console.error('Get customer ledger error:', error);
    res.status(500).json({ success: false, message: 'Failed to load customer ledger' });
  }
});

/**
 * POST /api/distribution/accounts/:userId/payments
 * Record a partial or full payment against a B2B customer's credit balance.
 */
router.post('/accounts/:userId/payments', [
  body('amount').isFloat({ gt: 0 }).withMessage('Payment amount must be greater than 0'),
  body('paymentMethod').optional().trim(),
  body('referenceNo').optional().trim(),
  body('notes').optional().trim()
], async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }

    const businessId = req.user.businessId;
    const userId = parseInt(req.params.userId, 10);
    const amount = Math.round(parseFloat(req.body.amount) * 100) / 100;
    const paymentMethod = req.body.paymentMethod || 'Bank Transfer';
    const referenceNo = req.body.referenceNo || null;
    const notes = req.body.notes || null;

    await connection.beginTransaction();

    const [users] = await connection.query(
      "SELECT UserId, Name, CurrentBalance FROM Users WHERE UserId = ? AND BusinessId = ? AND Role = 'CUSTOMER' FOR UPDATE",
      [userId, businessId]
    );
    if (users.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ success: false, message: 'Customer account not found' });
    }

    const oldBalance = parseFloat(users[0].CurrentBalance) || 0;
    const newBalance = Math.round((oldBalance - amount) * 100) / 100;

    await connection.query(
      'UPDATE Users SET CurrentBalance = ? WHERE UserId = ? AND BusinessId = ?',
      [newBalance, userId, businessId]
    );

    await connection.query(
      `INSERT INTO CustomerLedger (BusinessId, UserId, EntryType, Debit, Credit, BalanceAfter, PaymentMethod, ReferenceNo, Notes, CreatedBy)
       VALUES (?, ?, 'Payment', 0.00, ?, ?, ?, ?, ?, ?)`,
      [businessId, userId, amount, newBalance, paymentMethod, referenceNo, notes || `Payment received (${paymentMethod})`, req.user.UserId]
    );

    // Apply payment FIFO against oldest unpaid wholesale orders for this customer
    let remainingToApply = amount;
    const [unpaidOrders] = await connection.query(
      `SELECT OrderId, PaidAmount, DueAmount FROM Orders
       WHERE BusinessId = ? AND UserId = ? AND IsWholesale = TRUE AND DueAmount > 0
       ORDER BY OrderId ASC FOR UPDATE`,
      [businessId, userId]
    );
    for (const ord of unpaidOrders) {
      if (remainingToApply <= 0) break;
      const due = parseFloat(ord.DueAmount) || 0;
      const apply = Math.min(remainingToApply, due);
      const nextPaid = Math.round(((parseFloat(ord.PaidAmount) || 0) + apply) * 100) / 100;
      const nextDue = Math.max(0, Math.round((due - apply) * 100) / 100);
      const nextStatus = nextDue === 0 ? 'Paid' : 'Pending';
      await connection.query(
        'UPDATE Orders SET PaidAmount = ?, DueAmount = ?, PaymentStatus = ? WHERE OrderId = ?',
        [nextPaid, nextDue, nextStatus, ord.OrderId]
      );
      remainingToApply = Math.round((remainingToApply - apply) * 100) / 100;
    }

    await connection.commit();
    connection.release();

    res.status(201).json({
      success: true,
      message: 'Payment recorded successfully',
      data: { userId, amount, previousBalance: oldBalance, newBalance }
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Record customer payment error:', error);
    res.status(500).json({ success: false, message: 'Failed to record payment' });
  }
});

/**
 * POST /api/distribution/orders
 * Create a Wholesale B2B Invoice & Delivery Challan with:
 * - Trade Price (or custom wholesale unitPrice)
 * - Bonus quantity (e.g. 10 + 1 Free — billed at $0, deducted from stock)
 * - FEFO automatic batch allocation (soonest non-expired expiry first)
 * - Mutually-exclusive % or fixed-value discount + VAT Inclusive/Exclusive
 * - Credit limit enforcement + partial/full payment + CustomerLedger debit/credit entries
 */
router.post('/orders', [
  body('customerId').isInt({ min: 1 }).withMessage('B2B customerId is required'),
  body('items').isArray({ min: 1 }).withMessage('At least one item is required'),
  body('items.*.medicineId').isInt({ min: 1 }),
  body('items.*.quantity').isInt({ min: 1 }),
  body('items.*.bonusQuantity').optional().isInt({ min: 0 }),
  body('items.*.unitPrice').optional().isFloat({ min: 0 }),
  body('discountPercent').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
  body('discountValue').optional({ nullable: true }).isFloat({ min: 0 }),
  body('paidAmount').optional({ nullable: true }).isFloat({ min: 0 }),
  body('paymentMethod').optional().trim(),
  body('notes').optional().trim()
], async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Validation errors', errors: errors.array() });
    }

    const businessId = req.user.businessId;
    const {
      customerId,
      items,
      discountPercent = 0,
      discountValue = 0,
      paidAmount = 0,
      paymentMethod = 'Credit',
      notes = null
    } = req.body;

    const cleanPct = parseFloat(discountPercent) || 0;
    const cleanVal = parseFloat(discountValue) || 0;
    if (cleanPct > 0 && cleanVal > 0) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Cannot apply both percentage discount and fixed value discount at the same time'
      });
    }

    await connection.beginTransaction();

    const [businesses] = await connection.query(
      `SELECT BusinessName, LegalName, Country, Currency, TaxEnabled, TaxRate,
              TaxRegistrationNumber, LicenseNumber, PharmacistInChargeName, Address, City, State, Phone
       FROM Businesses WHERE BusinessId = ?`,
      [businessId]
    );
    if (businesses.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ success: false, message: 'Business not found' });
    }
    const business = businesses[0];

    const [customers] = await connection.query(
      "SELECT UserId, Name, Phone, Email, CreditLimit, CreditDays, CurrentBalance FROM Users WHERE UserId = ? AND BusinessId = ? AND Role = 'CUSTOMER' FOR UPDATE",
      [customerId, businessId]
    );
    if (customers.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ success: false, message: 'Selected B2B customer not found' });
    }
    const customer = customers[0];

    const preparedLines = [];
    for (const item of items) {
      const [meds] = await connection.query(
        `SELECT MedicineId, Name, Price, TradePrice, AverageCost, Stock, BaseUnit,
                IsTaxable, PriceIncludesTax, DEASchedule, UAEClassification
         FROM Medicines WHERE MedicineId = ? AND BusinessId = ? FOR UPDATE`,
        [item.medicineId, businessId]
      );
      if (meds.length === 0) {
        await connection.rollback();
        connection.release();
        return res.status(404).json({ success: false, message: `Medicine #${item.medicineId} not found` });
      }
      const med = meds[0];
      if (isProhibitedMedicine(med, business.Country)) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({ success: false, message: `"${med.Name}" is a prohibited substance and cannot be distributed` });
      }

      const billedQty = parseInt(item.quantity, 10);
      const bonusQty = parseInt(item.bonusQuantity, 10) || 0;
      const totalDispatchQty = billedQty + bonusQty;
      const currentStock = parseInt(med.Stock, 10) || 0;
      if (currentStock < totalDispatchQty) {
        await connection.rollback();
        connection.release();
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for "${med.Name}". Available: ${currentStock}, Required (Qty + Bonus): ${totalDispatchQty}`
        });
      }

      // FEFO batch allocation (soonest non-expired batches first)
      const [batches] = await connection.query(
        `SELECT BatchId, BatchNumber, ExpiryDate, QuantityRemaining
         FROM MedicineBatches
         WHERE BusinessId = ? AND MedicineId = ? AND QuantityRemaining > 0 AND ExpiryDate >= CURDATE()
         ORDER BY ExpiryDate ASC, BatchId ASC FOR UPDATE`,
        [businessId, med.MedicineId]
      );

      let allocatedBatchNumber = null;
      let allocatedBatchExpiry = null;
      const batchDeductions = [];
      let remainingNeed = totalDispatchQty;
      for (const batch of batches) {
        if (remainingNeed <= 0) break;
        const take = Math.min(remainingNeed, parseInt(batch.QuantityRemaining, 10));
        if (take > 0) {
          batchDeductions.push({ batchId: batch.BatchId, take, batchNumber: batch.BatchNumber, expiryDate: batch.ExpiryDate });
          if (!allocatedBatchNumber) {
            allocatedBatchNumber = batch.BatchNumber;
            allocatedBatchExpiry = batch.ExpiryDate;
          }
          remainingNeed -= take;
        }
      }

      const unitPrice = item.unitPrice !== undefined && item.unitPrice !== ''
        ? parseFloat(item.unitPrice)
        : (med.TradePrice != null ? parseFloat(med.TradePrice) : parseFloat(med.Price));

      preparedLines.push({
        medicineId: med.MedicineId,
        medicineName: med.Name,
        baseUnit: med.BaseUnit || 'Piece',
        quantity: billedQty,
        bonusQuantity: bonusQty,
        totalDispatchQty,
        price: unitPrice,
        costPrice: parseFloat(med.AverageCost) || 0,
        isTaxable: Boolean(med.IsTaxable),
        priceIncludesTax: Boolean(med.PriceIncludesTax),
        currentStock,
        newStock: currentStock - totalDispatchQty,
        batchNumber: allocatedBatchNumber,
        batchExpiry: allocatedBatchExpiry,
        batchDeductions
      });
    }

    // Calculate tax & discount on billed quantities (bonus quantities are free!)
    const taxResult = calculateOrderTax(
      preparedLines,
      { taxEnabled: business.TaxEnabled, taxRate: business.TaxRate },
      { discountPercent: cleanPct, discountValue: cleanVal }
    );

    const totalAmount = taxResult.totalAmount;
    const paidNow = Math.min(Math.max(0, Math.round((parseFloat(paidAmount) || 0) * 100) / 100), totalAmount);
    const dueAmount = Math.max(0, Math.round((totalAmount - paidNow) * 100) / 100);
    const creditLimit = parseFloat(customer.CreditLimit) || 0;
    const currentBalance = parseFloat(customer.CurrentBalance) || 0;

    if (dueAmount > 0 && creditLimit > 0 && (currentBalance + dueAmount) > creditLimit + 0.001) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({
        success: false,
        message: `Credit limit exceeded for ${customer.Name}. Limit: ${creditLimit.toFixed(2)}, Current Balance: ${currentBalance.toFixed(2)}, New Due: ${dueAmount.toFixed(2)}`
      });
    }

    const creditDays = parseInt(customer.CreditDays, 10) || 0;
    const dueDate = dueAmount > 0
      ? new Date(Date.now() + creditDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      : null;
    const paymentStatus = dueAmount === 0 ? 'Paid' : 'Pending';
    const currency = business.Currency || 'USD';

    const [orderRes] = await connection.query(
      `INSERT INTO Orders
       (BusinessId, UserId, Status, Source, IsWholesale, Subtotal, DiscountType, DiscountPercent, DiscountAmount,
        TaxRate, TaxAmount, TotalAmount, PaidAmount, DueAmount, DueDate, Currency,
        DeliveryAddress, CustomerName, CustomerPhone, PaymentMethod, PaymentStatus, CreatedBy, Notes)
       VALUES (?, ?, 'Delivered', 'POS', TRUE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Wholesale Dispatch', ?, ?, ?, ?, ?, ?)`,
      [
        businessId, customer.UserId, taxResult.subtotal, taxResult.discountType, taxResult.discountPercent,
        taxResult.discountAmount, taxResult.taxRate, taxResult.taxAmount, totalAmount, paidNow, dueAmount,
        dueDate, currency, customer.Name, customer.Phone || null, paymentMethod, paymentStatus, req.user.UserId, notes
      ]
    );
    const orderId = orderRes.insertId;

    for (const line of taxResult.items) {
      const batchExpirySql = line.batchExpiry
        ? (line.batchExpiry instanceof Date ? line.batchExpiry.toISOString().slice(0, 10) : String(line.batchExpiry).slice(0, 10))
        : null;
      await connection.query(
        `INSERT INTO OrderItems
         (BusinessId, OrderId, MedicineId, Quantity, BonusQuantity, Price, CostPrice, Subtotal, DiscountAmount, TaxAmount, IsTaxable, PriceIncludesTax, BatchNumber, BatchExpiry)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          businessId, orderId, line.medicineId, line.quantity, line.bonusQuantity || 0, line.price,
          line.costPrice, line.lineSubtotal, line.lineDiscount || 0, line.lineTax, line.isTaxable,
          line.priceIncludesTax, line.batchNumber || null, batchExpirySql
        ]
      );

      // Deduct FEFO batches
      for (const bd of line.batchDeductions || []) {
        await connection.query(
          'UPDATE MedicineBatches SET QuantityRemaining = GREATEST(QuantityRemaining - ?, 0) WHERE BatchId = ?',
          [bd.take, bd.batchId]
        );
      }

      // Deduct medicine total stock (billed + bonus)
      await connection.query(
        'UPDATE Medicines SET Stock = ?, UpdatedAt = CURRENT_TIMESTAMP WHERE MedicineId = ? AND BusinessId = ?',
        [line.newStock, line.medicineId, businessId]
      );

      await connection.query(
        `INSERT INTO InventoryTransactions (BusinessId, MedicineId, TransactionType, Quantity, PreviousStock, NewStock, Reason, PerformedBy)
         VALUES (?, ?, 'Stock Out', ?, ?, ?, ?, ?)`,
        [
          businessId, line.medicineId, line.totalDispatchQty, line.currentStock, line.newStock,
          `Wholesale Invoice #WS-${orderId} (${customer.Name}${line.bonusQuantity > 0 ? `, +${line.bonusQuantity} bonus` : ''}${line.batchNumber ? `, Batch ${line.batchNumber}` : ''})`,
          req.user.UserId
        ]
      );
    }

    // Post Invoice debit (+ Optional Payment credit) to CustomerLedger
    const balanceAfterInvoice = Math.round((currentBalance + totalAmount) * 100) / 100;
    await connection.query(
      `INSERT INTO CustomerLedger (BusinessId, UserId, OrderId, EntryType, Debit, Credit, BalanceAfter, PaymentMethod, ReferenceNo, Notes, CreatedBy)
       VALUES (?, ?, ?, 'Invoice', ?, 0.00, ?, ?, ?, ?, ?)`,
      [businessId, customer.UserId, orderId, totalAmount, balanceAfterInvoice, paymentMethod, `WS-${orderId}`, notes || `Wholesale Invoice #WS-${orderId}`, req.user.UserId]
    );

    let finalBalance = balanceAfterInvoice;
    if (paidNow > 0) {
      finalBalance = Math.round((balanceAfterInvoice - paidNow) * 100) / 100;
      await connection.query(
        `INSERT INTO CustomerLedger (BusinessId, UserId, OrderId, EntryType, Debit, Credit, BalanceAfter, PaymentMethod, ReferenceNo, Notes, CreatedBy)
         VALUES (?, ?, ?, 'Payment', 0.00, ?, ?, ?, ?, ?, ?)`,
        [businessId, customer.UserId, orderId, paidNow, finalBalance, paymentMethod, `WS-${orderId}`, `Initial payment on Invoice #WS-${orderId}`, req.user.UserId]
      );
    }

    await connection.query(
      'UPDATE Users SET CurrentBalance = ? WHERE UserId = ? AND BusinessId = ?',
      [finalBalance, customer.UserId, businessId]
    );

    await connection.commit();
    connection.release();

    res.status(201).json({
      success: true,
      message: 'Wholesale invoice created successfully',
      data: {
        orderId,
        invoiceNumber: `WS-${orderId}`,
        orderDate: new Date().toISOString(),
        dueDate,
        currency,
        subtotal: taxResult.subtotal,
        discountType: taxResult.discountType,
        discountPercent: taxResult.discountPercent,
        discountAmount: taxResult.discountAmount,
        taxRate: taxResult.taxRate,
        taxAmount: taxResult.taxAmount,
        totalAmount,
        paidAmount: paidNow,
        dueAmount,
        paymentStatus,
        paymentMethod,
        customer: {
          userId: customer.UserId,
          name: customer.Name,
          phone: customer.Phone,
          previousBalance: currentBalance,
          newBalance: finalBalance
        },
        business: {
          name: business.BusinessName,
          legalName: business.LegalName,
          taxRegistrationNumber: business.TaxRegistrationNumber,
          licenseNumber: business.LicenseNumber,
          phone: business.Phone,
          address: `${business.Address || ''} ${business.City || ''} ${business.State || ''}`.trim()
        },
        items: taxResult.items.map((i) => ({
          medicineId: i.medicineId,
          name: i.medicineName,
          baseUnit: i.baseUnit,
          quantity: i.quantity,
          bonusQuantity: i.bonusQuantity || 0,
          totalDispatched: i.totalDispatchQty,
          price: i.price,
          subtotal: i.lineSubtotal,
          taxAmount: i.lineTax,
          lineTotal: i.lineTotal,
          batchNumber: i.batchNumber,
          batchExpiry: i.batchExpiry
        }))
      }
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Create wholesale order error:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to create wholesale invoice' });
  }
});

module.exports = router;
