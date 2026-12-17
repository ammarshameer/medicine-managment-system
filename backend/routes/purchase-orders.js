const express = require('express');
const { body, query, validationResult } = require('express-validator');
const { query: dbQuery, pool } = require('../config/database');
const { authenticateToken, requireTenant, requireMenuAccess } = require('../middleware/auth');
const { isControlledMedicine, insertControlledLog } = require('../utils/controlledDrugs');

const router = express.Router();

// Accessible to BUSINESS_OWNER, platform admins, or STAFF explicitly granted 'purchase-orders' menu access
router.use(authenticateToken, requireTenant, requireMenuAccess('purchase-orders'));

/**
 * GET /api/purchase-orders
 * List purchase orders with filters
 */
router.get('/', [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('status').optional().isIn(['Draft', 'Ordered', 'Received', 'Cancelled', 'all']),
  query('vendorId').optional().isInt(),
  query('search').optional().isString()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation errors',
        errors: errors.array()
      });
    }

    const businessId = req.user.businessId;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;
    const status = req.query.status;
    const vendorId = req.query.vendorId;
    const search = req.query.search;

    let whereClause = 'WHERE po.BusinessId = ?';
    const params = [businessId];

    if (status && status !== 'all') {
      whereClause += ' AND po.Status = ?';
      params.push(status);
    }

    if (vendorId) {
      whereClause += ' AND po.VendorId = ?';
      params.push(vendorId);
    }

    if (search) {
      whereClause += ' AND (po.OrderNumber LIKE ? OR v.Name LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    const countResult = await dbQuery(
      `SELECT COUNT(*) as total 
       FROM PurchaseOrders po
       LEFT JOIN Vendors v ON po.VendorId = v.VendorId
       ${whereClause}`,
      params
    );
    const total = countResult[0].total;

    const orders = await dbQuery(
      `SELECT 
        po.PurchaseOrderId, po.BusinessId, po.VendorId, po.OrderNumber, po.OrderDate,
        po.Status, po.TotalAmount, po.Notes, po.ReceivedAt, po.CreatedBy, po.CreatedAt,
        v.Name as VendorName, v.Phone as VendorPhone,
        u.Name as CreatorName,
        COUNT(poi.PurchaseOrderItemId) as ItemCount
       FROM PurchaseOrders po
       LEFT JOIN Vendors v ON po.VendorId = v.VendorId
       LEFT JOIN Users u ON po.CreatedBy = u.UserId
       LEFT JOIN PurchaseOrderItems poi ON po.PurchaseOrderId = poi.PurchaseOrderId
       ${whereClause}
       GROUP BY po.PurchaseOrderId
       ORDER BY po.CreatedAt DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      success: true,
      data: {
        purchaseOrders: orders.map(po => ({
          id: po.PurchaseOrderId,
          businessId: po.BusinessId,
          vendorId: po.VendorId,
          vendorName: po.VendorName,
          vendorPhone: po.VendorPhone,
          orderNumber: po.OrderNumber,
          orderDate: po.OrderDate,
          status: po.Status,
          totalAmount: parseFloat(po.TotalAmount) || 0,
          notes: po.Notes,
          receivedAt: po.ReceivedAt,
          createdBy: po.CreatedBy,
          creatorName: po.CreatorName,
          itemCount: parseInt(po.ItemCount, 10) || 0,
          createdAt: po.CreatedAt
        })),
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit)
        }
      }
    });
  } catch (error) {
    console.error('Error fetching purchase orders:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch purchase orders'
    });
  }
});

/**
 * GET /api/purchase-orders/:id
 * Get single PO with line items
 */
router.get('/:id', async (req, res) => {
  try {
    const businessId = req.user.businessId;
    const poId = parseInt(req.params.id, 10);

    const orders = await dbQuery(
      `SELECT 
        po.PurchaseOrderId, po.BusinessId, po.VendorId, po.OrderNumber, po.OrderDate,
        po.Status, po.TotalAmount, po.Notes, po.ReceivedAt, po.CreatedBy, po.CreatedAt,
        v.Name as VendorName, v.ContactPerson as VendorContactPerson, v.Email as VendorEmail, v.Phone as VendorPhone, v.Address as VendorAddress,
        u.Name as CreatorName
       FROM PurchaseOrders po
       LEFT JOIN Vendors v ON po.VendorId = v.VendorId
       LEFT JOIN Users u ON po.CreatedBy = u.UserId
       WHERE po.PurchaseOrderId = ? AND po.BusinessId = ?`,
      [poId, businessId]
    );

    if (orders.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Purchase order not found'
      });
    }

    const po = orders[0];

    const items = await dbQuery(
      `SELECT 
        poi.PurchaseOrderItemId, poi.MedicineId, poi.PurchaseUnit, poi.UnitsPerPack, poi.Quantity, poi.TotalPiecesReceived, poi.UnitCost, poi.Subtotal,
        m.Name as MedicineName, m.Stock as CurrentStock, m.AverageCost as CurrentAverageCost, m.Price as RetailPrice,
        m.BaseUnit as BaseUnit
       FROM PurchaseOrderItems poi
       JOIN Medicines m ON poi.MedicineId = m.MedicineId
       WHERE poi.PurchaseOrderId = ? AND poi.BusinessId = ?`,
      [poId, businessId]
    );

    res.json({
      success: true,
      data: {
        purchaseOrder: {
          id: po.PurchaseOrderId,
          businessId: po.BusinessId,
          vendorId: po.VendorId,
          vendorName: po.VendorName,
          vendorContactPerson: po.VendorContactPerson,
          vendorEmail: po.VendorEmail,
          vendorPhone: po.VendorPhone,
          vendorAddress: po.VendorAddress,
          orderNumber: po.OrderNumber,
          orderDate: po.OrderDate,
          status: po.Status,
          totalAmount: parseFloat(po.TotalAmount) || 0,
          notes: po.Notes,
          receivedAt: po.ReceivedAt,
          createdBy: po.CreatedBy,
          creatorName: po.CreatorName,
          createdAt: po.CreatedAt,
          items: items.map(item => ({
            id: item.PurchaseOrderItemId,
            medicineId: item.MedicineId,
            medicineName: item.MedicineName,
            purchaseUnit: item.PurchaseUnit || 'Box',
            baseUnit: item.BaseUnit || 'Piece',
            unitsPerPack: parseInt(item.UnitsPerPack, 10) || 1,
            totalPiecesReceived: parseInt(item.TotalPiecesReceived, 10) || 0,
            currentStock: item.CurrentStock,
            currentAverageCost: parseFloat(item.CurrentAverageCost) || 0,
            retailPrice: parseFloat(item.RetailPrice) || 0,
            quantity: item.Quantity,
            unitCost: parseFloat(item.UnitCost) || 0,
            subtotal: parseFloat(item.Subtotal) || 0
          }))
        }
      }
    });
  } catch (error) {
    console.error('Error fetching purchase order details:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch purchase order details'
    });
  }
});

/**
 * POST /api/purchase-orders
 * Create new Purchase Order with items
 */
router.post('/', [
  body('vendorId').isInt().withMessage('Valid vendor ID is required'),
  body('orderDate').isISO8601().withMessage('Valid order date is required'),
  body('status').optional().isIn(['Draft', 'Ordered']),
  body('notes').optional().isString(),
  body('items').isArray({ min: 1 }).withMessage('At least one line item is required'),
  body('items.*.medicineId').isInt().withMessage('Valid medicine ID is required'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('Quantity must be at least 1'),
  body('items.*.unitCost').isFloat({ min: 0.01 }).withMessage('UnitCost must be greater than 0')
], async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Validation errors',
        errors: errors.array()
      });
    }

    const businessId = req.user.businessId;
    const { vendorId, orderDate, notes, items, status = 'Draft' } = req.body;
    // OrderDate is a DATE column: normalize any ISO timestamp to YYYY-MM-DD.
    const normalizedOrderDate = String(orderDate).slice(0, 10);

    // Verify vendor belongs to this business
    const [vendors] = await connection.query(
      'SELECT VendorId FROM Vendors WHERE VendorId = ? AND BusinessId = ?',
      [vendorId, businessId]
    );

    if (vendors.length === 0) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Selected vendor does not exist in this pharmacy'
      });
    }

    // Verify all medicines belong to this business
    const medicineIds = [...new Set(items.map(i => i.medicineId))];
    const [medicines] = await connection.query(
      `SELECT MedicineId, Name, PurchaseUnit, BaseUnit, UnitsPerPack FROM Medicines WHERE BusinessId = ? AND MedicineId IN (?)`,
      [businessId, medicineIds]
    );

    if (medicines.length !== medicineIds.length) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'One or more selected medicines do not exist in your catalog'
      });
    }

    const medMap = new Map(medicines.map((m) => [m.MedicineId, m]));

    await connection.beginTransaction();

    // Generate Order Number: PO-YYYYMMDD-XXXX
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `PO-${dateStr}-${randSuffix}`;

    let totalAmount = 0;
    const calculatedItems = items.map(item => {
      const med = medMap.get(item.medicineId);
      const qty = parseInt(item.quantity, 10);
      const cost = parseFloat(item.unitCost);
      const unitsPerPack = Math.max(1, parseInt(item.unitsPerPack, 10) || parseInt(med?.UnitsPerPack, 10) || 1);
      const purchaseUnit = (item.purchaseUnit || med?.PurchaseUnit || 'Box').toString().trim().slice(0, 30);
      const subtotal = Math.round(qty * cost * 100) / 100;
      totalAmount += subtotal;
      return {
        medicineId: item.medicineId,
        purchaseUnit,
        unitsPerPack,
        batchNumber: item.batchNumber ? String(item.batchNumber).trim().slice(0, 60) : null,
        expiryDate: item.expiryDate ? String(item.expiryDate).slice(0, 10) : null,
        quantity: qty,
        unitCost: cost,
        subtotal
      };
    });

    const [poResult] = await connection.query(
      `INSERT INTO PurchaseOrders (BusinessId, VendorId, OrderNumber, OrderDate, Status, TotalAmount, Notes, CreatedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [businessId, vendorId, orderNumber, normalizedOrderDate, status, totalAmount, notes || null, req.user.UserId]
    );

    const poId = poResult.insertId;

    for (const item of calculatedItems) {
      await connection.query(
        `INSERT INTO PurchaseOrderItems (PurchaseOrderId, BusinessId, MedicineId, PurchaseUnit, UnitsPerPack, BatchNumber, ExpiryDate, Quantity, UnitCost, Subtotal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [poId, businessId, item.medicineId, item.purchaseUnit, item.unitsPerPack, item.batchNumber, item.expiryDate, item.quantity, item.unitCost, item.subtotal]
      );
    }

    await connection.commit();
    connection.release();

    res.status(201).json({
      success: true,
      message: 'Purchase order created successfully',
      data: {
        purchaseOrderId: poId,
        orderNumber,
        totalAmount,
        status
      }
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Error creating purchase order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create purchase order'
    });
  }
});

/**
 * POST /api/purchase-orders/:id/receive
 * Atomically receive PO:
 * - Update PO status to Received & set ReceivedAt
 * - Increment stock
 * - Recalculate weighted average cost (AverageCost)
 * - Record InventoryTransactions (Stock In)
 */
router.post('/:id/receive', async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const businessId = req.user.businessId;
    const poId = parseInt(req.params.id, 10);

    await connection.beginTransaction();

    const [pos] = await connection.query(
      `SELECT PurchaseOrderId, OrderNumber, Status 
       FROM PurchaseOrders 
       WHERE PurchaseOrderId = ? AND BusinessId = ?
       FOR UPDATE`,
      [poId, businessId]
    );

    if (pos.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({
        success: false,
        message: 'Purchase order not found'
      });
    }

    const po = pos[0];
    if (po.Status === 'Received') {
      await connection.rollback();
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'This purchase order has already been received'
      });
    }

    if (po.Status === 'Cancelled') {
      await connection.rollback();
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Cannot receive a cancelled purchase order'
      });
    }

    // Get line items
    const [items] = await connection.query(
      `SELECT PurchaseOrderItemId, MedicineId, PurchaseUnit, UnitsPerPack, BatchNumber, ExpiryDate, Quantity, UnitCost, Subtotal
       FROM PurchaseOrderItems
       WHERE PurchaseOrderId = ? AND BusinessId = ?`,
      [poId, businessId]
    );

    if (items.length === 0) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Purchase order has no items'
      });
    }

    const [businessRows] = await connection.query(
      'SELECT Country FROM Businesses WHERE BusinessId = ?',
      [businessId]
    );
    const country = businessRows.length > 0 ? businessRows[0].Country : null;

    // Update each medicine atomically
    for (const item of items) {
      const [meds] = await connection.query(
        `SELECT MedicineId, Stock, AverageCost, Name, PurchaseUnit, BaseUnit, UnitsPerPack, DEASchedule, UAEClassification
         FROM Medicines
         WHERE MedicineId = ? AND BusinessId = ?
         FOR UPDATE`,
        [item.MedicineId, businessId]
      );

      if (meds.length === 0) {
        throw new Error(`Medicine #${item.MedicineId} not found in this business`);
      }

      const med = meds[0];
      const currentStock = parseInt(med.Stock, 10) || 0;
      const currentAvgCost = parseFloat(med.AverageCost) || 0;
      const bulkQty = parseInt(item.Quantity, 10);
      const unitsPerPack = Math.max(1, parseInt(item.UnitsPerPack, 10) || parseInt(med.UnitsPerPack, 10) || 1);
      const purchaseUnit = item.PurchaseUnit || med.PurchaseUnit || 'Box';
      const baseUnit = med.BaseUnit || 'Piece';
      const addPieces = bulkQty * unitsPerPack;
      const bulkPackCost = parseFloat(item.UnitCost);
      const pieceUnitCost = bulkPackCost / unitsPerPack;

      const newStock = currentStock + addPieces;
      // Weighted average cost per piece:
      // newAvgCost = ((currentStock * currentAvgCost) + (addPieces * pieceUnitCost)) / newStock
      const totalInventoryVal = (currentStock * currentAvgCost) + (addPieces * pieceUnitCost);
      const newAvgCost = newStock > 0
        ? Math.round((totalInventoryVal / newStock) * 100) / 100
        : Math.round(pieceUnitCost * 100) / 100;

      // 1. Update Medicine stock (in pieces) & AverageCost (per piece)
      await connection.query(
        `UPDATE Medicines 
         SET Stock = ?, AverageCost = ? 
         WHERE MedicineId = ? AND BusinessId = ?`,
        [newStock, newAvgCost, item.MedicineId, businessId]
      );

      // Record total pieces received on the PO line item
      await connection.query(
        `UPDATE PurchaseOrderItems SET TotalPiecesReceived = ? WHERE PurchaseOrderItemId = ?`,
        [addPieces, item.PurchaseOrderItemId]
      );

      // Automatically record a FEFO MedicineBatches row when batch/expiry is provided
      if (item.BatchNumber || item.ExpiryDate) {
        const batchNo = item.BatchNumber || `BATCH-${po.OrderNumber}`;
        const batchExp = item.ExpiryDate
          ? String(item.ExpiryDate).slice(0, 10)
          : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        await connection.query(
          `INSERT INTO MedicineBatches (BusinessId, MedicineId, BatchNumber, ExpiryDate, QuantityReceived, QuantityRemaining, UnitCost, PurchaseOrderId)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [businessId, item.MedicineId, batchNo, batchExp, addPieces, addPieces, Math.round(pieceUnitCost * 100) / 100, poId]
        );
      }

      // 2. Insert InventoryTransactions record (quantity in pieces, noting bulk conversion)
      const reasonText = unitsPerPack > 1
        ? `PO Received #${po.OrderNumber}: ${bulkQty} ${purchaseUnit} x ${unitsPerPack} ${baseUnit} = ${addPieces} ${baseUnit} (Unit cost ${pieceUnitCost.toFixed(2)}/${baseUnit})`
        : `PO Received #${po.OrderNumber} (Unit cost ${pieceUnitCost.toFixed(2)})`;

      await connection.query(
        `INSERT INTO InventoryTransactions 
         (BusinessId, MedicineId, TransactionType, Quantity, PreviousStock, NewStock, Reason, PerformedBy)
         VALUES (?, ?, 'Stock In', ?, ?, ?, ?, ?)`,
        [
          businessId,
          item.MedicineId,
          addPieces,
          currentStock,
          newStock,
          reasonText,
          req.user.UserId
        ]
      );

      // 3. Controlled substances must be logged when received into stock (in pieces)
      if (isControlledMedicine(med, country)) {
        await insertControlledLog((sql, params) => connection.query(sql, params).then(([rows]) => rows), {
          businessId,
          medicineId: item.MedicineId,
          orderId: null,
          prescriptionId: null,
          action: 'Received',
          quantity: addPieces,
          performedBy: req.user.UserId,
          notes: `PO Received #${po.OrderNumber}`
        });
      }
    }

    // Update PO status
    await connection.query(
      `UPDATE PurchaseOrders 
       SET Status = 'Received', ReceivedAt = NOW() 
       WHERE PurchaseOrderId = ? AND BusinessId = ?`,
      [poId, businessId]
    );

    await connection.commit();
    connection.release();

    res.json({
      success: true,
      message: `Purchase order #${po.OrderNumber} received successfully. Inventory and average costs updated.`
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Error receiving purchase order:', error);
    res.status(500).json({
      success: false,
      message: error.message || 'Failed to receive purchase order'
    });
  }
});

/**
 * PUT /api/purchase-orders/:id/cancel
 * Cancel a Draft or Ordered PO
 */
router.put('/:id/cancel', async (req, res) => {
  try {
    const businessId = req.user.businessId;
    const poId = parseInt(req.params.id, 10);

    const pos = await dbQuery(
      'SELECT PurchaseOrderId, Status FROM PurchaseOrders WHERE PurchaseOrderId = ? AND BusinessId = ?',
      [poId, businessId]
    );

    if (pos.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Purchase order not found'
      });
    }

    if (pos[0].Status === 'Received') {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel an order that has already been received'
      });
    }

    await dbQuery(
      `UPDATE PurchaseOrders SET Status = 'Cancelled' WHERE PurchaseOrderId = ? AND BusinessId = ?`,
      [poId, businessId]
    );

    res.json({
      success: true,
      message: 'Purchase order cancelled successfully'
    });
  } catch (error) {
    console.error('Error cancelling purchase order:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel purchase order'
    });
  }
});

module.exports = router;
