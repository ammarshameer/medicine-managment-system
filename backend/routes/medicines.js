const express = require('express');
const { body, query, validationResult } = require('express-validator');
const { query: dbQuery } = require('../config/database');
const { authenticateToken, requireTenant, requireBusinessOwnerAccess, resolveBusinessId } = require('../middleware/auth');
const { uploadSingle } = require('../middleware/upload');
const { findMedicineAlternatives } = require('../utils/saltAiFinder');
const router = express.Router();

// Get all medicines (authenticated, tenant scoped; SUPER_ADMIN may opt into one business)
router.get('/', [
  authenticateToken,
  requireTenant,
  query('businessId').optional().isInt({ min: 1 }).withMessage('Business ID must be an integer'),
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('category').optional().isInt().withMessage('Category must be an integer'),
  query('search').optional().isLength({ min: 1 }).withMessage('Search term cannot be empty'),
  query('sortBy').optional().isIn(['name', 'price', 'stock']).withMessage('Invalid sort field'),
  query('sortOrder').optional().isIn(['asc', 'desc']).withMessage('Sort order must be asc or desc')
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

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const category = req.query.category;
    const search = req.query.search;
    const sortBy = req.query.sortBy || 'name';
    const sortOrder = req.query.sortOrder || 'asc';

    // Build WHERE clause with tenant filtering
    let whereClause = 'WHERE m.IsActive = TRUE';
    const params = [];

    // Tenant filtering: platform admins see all businesses unless a tenant is
    // selected via X-Business-Id / businessId; everyone else is pinned to theirs.
    const scopedBusinessId = resolveBusinessId(req);
    if (scopedBusinessId) {
      whereClause += ' AND m.BusinessId = ?';
      params.push(scopedBusinessId);
    }

    if (category) {
      whereClause += ' AND m.CategoryId = ?';
      params.push(category);
    }

    if (search) {
      whereClause += ' AND (m.Name LIKE ? OR m.ActiveIngredients LIKE ? OR m.Description LIKE ? OR m.Manufacturer LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total 
      FROM Medicines m 
      ${whereClause}
    `;
    const countResult = await dbQuery(countQuery, params);
    const total = countResult[0].total;

    // Get medicines with pagination
    const medicinesQuery = `
      SELECT 
        m.MedicineId,
        m.BusinessId,
        m.Name,
        m.ActiveIngredients,
        m.Description,
        m.Price,
        m.TradePrice,
        m.AverageCost,
        m.Stock,
        m.PurchaseUnit,
        m.BaseUnit,
        m.UnitsPerPack,
        m.ExpiryDate,
        m.Manufacturer,
        m.ImagePath,
        m.RequiresPrescription,
        m.DEASchedule,
        m.UAEClassification,
        m.IsTaxable,
        m.PriceIncludesTax,
        c.CategoryId,
        c.CategoryName
      FROM Medicines m
      LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
      ${whereClause}
      ORDER BY m.${sortBy} ${sortOrder}
      LIMIT ? OFFSET ?
    `;
    const medicines = await dbQuery(medicinesQuery, [...params, limit, offset]);

    res.json({
      success: true,
      data: {
        medicines: medicines.map(medicine => ({
          id: medicine.MedicineId,
          businessId: medicine.BusinessId,
          name: medicine.Name,
          activeIngredients: medicine.ActiveIngredients || null,
          description: medicine.Description,
          price: parseFloat(medicine.Price),
          tradePrice: medicine.TradePrice != null ? parseFloat(medicine.TradePrice) : null,
          averageCost: parseFloat(medicine.AverageCost || 0),
          stock: medicine.Stock,
          purchaseUnit: medicine.PurchaseUnit || 'Box',
          baseUnit: medicine.BaseUnit || 'Piece',
          unitsPerPack: parseInt(medicine.UnitsPerPack, 10) || 1,
          expiryDate: medicine.ExpiryDate,
          manufacturer: medicine.Manufacturer,
          imagePath: medicine.ImagePath,
          requiresPrescription: Boolean(medicine.RequiresPrescription),
          deaSchedule: medicine.DEASchedule || 'None',
          uaeClassification: medicine.UAEClassification || 'OTC',
          isTaxable: Boolean(medicine.IsTaxable !== 0),
          priceIncludesTax: Boolean(medicine.PriceIncludesTax !== 0),
          category: medicine.CategoryId ? {
            id: medicine.CategoryId,
            name: medicine.CategoryName
          } : null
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
    console.error('Get medicines error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Salt & AI Alternative Finder: resolves a missing/out-of-stock brand to its
// active salt(s) via DrugSaltReference + Gemini AI fallback, then returns in-stock
// store alternatives containing the same salt(s).
router.get('/alternatives', authenticateToken, requireTenant, async (req, res) => {
  try {
    const businessId = resolveBusinessId(req);
    const q = String(req.query.q || '').trim();
    if (!businessId) {
      return res.status(400).json({ success: false, message: 'Business context is required' });
    }
    const result = await findMedicineAlternatives(dbQuery, { businessId, queryText: q });
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('Salt/AI alternatives error:', error);
    return res.status(500).json({ success: false, message: 'Failed to search salt alternatives' });
  }
});

// Get single medicine by ID (authenticated, tenant scoped)
router.get('/:id', authenticateToken, requireTenant, [
  query('businessId').optional().isInt({ min: 1 }).withMessage('Business ID must be an integer')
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

    const medicineId = req.params.id;

    // Build WHERE clause with tenant filtering
    let whereClause = 'WHERE m.MedicineId = ? AND m.IsActive = TRUE';
    const params = [medicineId];

    const scopedBusinessId = resolveBusinessId(req);
    if (scopedBusinessId) {
      whereClause += ' AND m.BusinessId = ?';
      params.push(scopedBusinessId);
    }

    const medicines = await dbQuery(`
      SELECT 
        m.MedicineId,
        m.BusinessId,
        m.Name,
        m.ActiveIngredients,
        m.Description,
        m.Price,
        m.Stock,
        m.PurchaseUnit,
        m.BaseUnit,
        m.UnitsPerPack,
        m.ExpiryDate,
        m.Manufacturer,
        m.ImagePath,
        m.RequiresPrescription,
        c.CategoryId,
        c.CategoryName
      FROM Medicines m
      LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
      ${whereClause}
    `, params);

    if (medicines.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Medicine not found'
      });
    }

    const medicine = medicines[0];

    res.json({
      success: true,
      data: {
        id: medicine.MedicineId,
        businessId: medicine.BusinessId,
        name: medicine.Name,
        description: medicine.Description,
        price: parseFloat(medicine.Price),
        stock: medicine.Stock,
        purchaseUnit: medicine.PurchaseUnit || 'Box',
        baseUnit: medicine.BaseUnit || 'Piece',
        unitsPerPack: parseInt(medicine.UnitsPerPack, 10) || 1,
        expiryDate: medicine.ExpiryDate,
        manufacturer: medicine.Manufacturer,
        imagePath: medicine.ImagePath,
        requiresPrescription: medicine.RequiresPrescription,
        category: medicine.CategoryId ? {
          id: medicine.CategoryId,
          name: medicine.CategoryName
        } : null
      }
    });

  } catch (error) {
    console.error('Get medicine error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Add new medicine (business owner or SUPER_ADMIN only, with tenant isolation)
router.post('/', authenticateToken, requireTenant, requireBusinessOwnerAccess, [
  body('name').trim().isLength({ min: 2, max: 200 }).withMessage('Name must be between 2 and 200 characters'),
  body('categoryId').optional().isInt().withMessage('Category ID must be an integer'),
  body('description').optional().trim().isLength({ max: 1000 }).withMessage('Description too long'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be a positive number'),
  body('stock').isInt({ min: 0 }).withMessage('Stock must be a non-negative integer'),
  body('expiryDate').optional().isISO8601().withMessage('Invalid expiry date format'),
  body('manufacturer').optional().trim().isLength({ max: 100 }).withMessage('Manufacturer name too long'),
  body('requiresPrescription').optional().isBoolean().withMessage('Requires prescription must be boolean'),
  body('deaSchedule').optional().isIn(['None', 'I', 'II', 'III', 'IV', 'V']),
  body('uaeClassification').optional().isIn(['OTC', 'Pharmacist-Only', 'POM', 'Controlled', 'Semi-Controlled', 'Narcotic']),
  body('isTaxable').optional().isBoolean(),
  body('priceIncludesTax').optional().isBoolean()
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

    const {
      name,
      categoryId,
      description,
      price,
      stock,
      expiryDate,
      manufacturer,
      requiresPrescription = false,
      deaSchedule = 'None',
      uaeClassification = 'OTC',
      isTaxable = true,
      priceIncludesTax = false,
      purchaseUnit = 'Box',
      baseUnit = 'Piece',
      unitsPerPack = 1
    } = req.body;
    const cleanUnitsPerPack = Math.max(1, parseInt(unitsPerPack, 10) || 1);
    const cleanPurchaseUnit = String(purchaseUnit || 'Box').trim().slice(0, 30) || 'Box';
    const cleanBaseUnit = String(baseUnit || 'Piece').trim().slice(0, 30) || 'Piece';

    // Get businessId from authenticated user (SUPER_ADMIN can specify businessId)
    const businessId = resolveBusinessId(req);

    if (!businessId) {
      return res.status(400).json({
        success: false,
        message: 'Business ID is required'
      });
    }

    // Verify category exists and belongs to the same business
    if (categoryId) {
      const categories = await dbQuery(
        'SELECT CategoryId FROM Categories WHERE CategoryId = ? AND BusinessId = ? AND IsActive = TRUE', 
        [categoryId, businessId]
      );
      if (categories.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category or category does not belong to your business'
        });
      }
    }

    // Insert medicine with businessId
    const result = await dbQuery(`
      INSERT INTO Medicines 
      (BusinessId, Name, CategoryId, Description, Price, Stock, PurchaseUnit, BaseUnit, UnitsPerPack, ExpiryDate, Manufacturer, RequiresPrescription, DEASchedule, UAEClassification, IsTaxable, PriceIncludesTax)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      businessId, name, categoryId, description, price, stock, cleanPurchaseUnit, cleanBaseUnit, cleanUnitsPerPack, expiryDate || null, manufacturer, 
      requiresPrescription, deaSchedule, uaeClassification, isTaxable ? 1 : 0, priceIncludesTax ? 1 : 0
    ]);

    // Get the created medicine
    const medicines = await dbQuery(`
      SELECT 
        m.MedicineId,
        m.BusinessId,
        m.Name,
        m.ActiveIngredients,
        m.Description,
        m.Price,
        m.Stock,
        m.PurchaseUnit,
        m.BaseUnit,
        m.UnitsPerPack,
        m.ExpiryDate,
        m.Manufacturer,
        m.RequiresPrescription,
        m.DEASchedule,
        m.UAEClassification,
        m.IsTaxable,
        m.PriceIncludesTax,
        c.CategoryId,
        c.CategoryName
      FROM Medicines m
      LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
      WHERE m.MedicineId = ?
    `, [result.insertId]);

    const medicine = medicines[0];

    res.status(201).json({
      success: true,
      message: 'Medicine added successfully',
      data: {
        id: medicine.MedicineId,
        businessId: medicine.BusinessId,
        name: medicine.Name,
        description: medicine.Description,
        price: parseFloat(medicine.Price),
        stock: medicine.Stock,
        purchaseUnit: medicine.PurchaseUnit || 'Box',
        baseUnit: medicine.BaseUnit || 'Piece',
        unitsPerPack: parseInt(medicine.UnitsPerPack, 10) || 1,
        expiryDate: medicine.ExpiryDate,
        manufacturer: medicine.Manufacturer,
        requiresPrescription: Boolean(medicine.RequiresPrescription),
        deaSchedule: medicine.DEASchedule || 'None',
        uaeClassification: medicine.UAEClassification || 'OTC',
        isTaxable: Boolean(medicine.IsTaxable !== 0),
        priceIncludesTax: Boolean(medicine.PriceIncludesTax !== 0),
        category: medicine.CategoryId ? {
          id: medicine.CategoryId,
          name: medicine.CategoryName
        } : null
      }
    });

  } catch (error) {
    console.error('Add medicine error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Update medicine (business owner or SUPER_ADMIN only, with tenant isolation)
router.put('/:id', authenticateToken, requireTenant, requireBusinessOwnerAccess, [
  body('name').optional().trim().isLength({ min: 2, max: 200 }).withMessage('Name must be between 2 and 200 characters'),
  body('categoryId').optional().isInt().withMessage('Category ID must be an integer'),
  body('description').optional().trim().isLength({ max: 1000 }).withMessage('Description too long'),
  body('price').optional().isFloat({ min: 0 }).withMessage('Price must be a positive number'),
  body('stock').optional().isInt({ min: 0 }).withMessage('Stock must be a non-negative integer'),
  body('expiryDate').optional().isISO8601().withMessage('Invalid expiry date format'),
  body('manufacturer').optional().trim().isLength({ max: 100 }).withMessage('Manufacturer name too long'),
  body('requiresPrescription').optional().isBoolean().withMessage('Requires prescription must be boolean'),
  body('isActive').optional().isBoolean().withMessage('Is active must be boolean'),
  body('deaSchedule').optional().isIn(['None', 'I', 'II', 'III', 'IV', 'V']),
  body('uaeClassification').optional().isIn(['OTC', 'Pharmacist-Only', 'POM', 'Controlled', 'Semi-Controlled', 'Narcotic']),
  body('isTaxable').optional().isBoolean(),
  body('priceIncludesTax').optional().isBoolean()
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

    const medicineId = req.params.id;
    const updateFields = [];
    const params = [];

    // Get businessId from authenticated user
    const businessId = resolveBusinessId(req);

    // Build dynamic update query
    const allowedFields = [
      'name', 'activeIngredients', 'categoryId', 'description', 'price', 'tradePrice', 'stock', 'purchaseUnit', 'baseUnit', 'unitsPerPack',
      'expiryDate', 'manufacturer', 'requiresPrescription', 'isActive', 'deaSchedule',
      'uaeClassification', 'isTaxable', 'priceIncludesTax'
    ];
    const fieldMapping = {
      name: 'Name',
      activeIngredients: 'ActiveIngredients',
      categoryId: 'CategoryId',
      description: 'Description',
      price: 'Price',
      tradePrice: 'TradePrice',
      stock: 'Stock',
      purchaseUnit: 'PurchaseUnit',
      baseUnit: 'BaseUnit',
      unitsPerPack: 'UnitsPerPack',
      expiryDate: 'ExpiryDate',
      manufacturer: 'Manufacturer',
      requiresPrescription: 'RequiresPrescription',
      isActive: 'IsActive',
      deaSchedule: 'DEASchedule',
      uaeClassification: 'UAEClassification',
      isTaxable: 'IsTaxable',
      priceIncludesTax: 'PriceIncludesTax'
    };

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updateFields.push(`${fieldMapping[field]} = ?`);
        params.push(req.body[field]);
      }
    }

    if (updateFields.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid fields to update'
      });
    }

    // Verify category exists and belongs to the same business if provided
    if (req.body.categoryId) {
      const categories = await dbQuery(
        'SELECT CategoryId FROM Categories WHERE CategoryId = ? AND BusinessId = ? AND IsActive = TRUE', 
        [req.body.categoryId, businessId]
      );
      if (categories.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category or category does not belong to your business'
        });
      }
    }

    params.push(medicineId, businessId);

    // Update medicine with tenant filtering
    await dbQuery(`
      UPDATE Medicines 
      SET ${updateFields.join(', ')}, UpdatedAt = CURRENT_TIMESTAMP 
      WHERE MedicineId = ? AND BusinessId = ?
    `, params);

    // Get updated medicine
    const medicines = await dbQuery(`
      SELECT 
        m.MedicineId,
        m.BusinessId,
        m.Name,
        m.ActiveIngredients,
        m.Description,
        m.Price,
        m.Stock,
        m.PurchaseUnit,
        m.BaseUnit,
        m.UnitsPerPack,
        m.ExpiryDate,
        m.Manufacturer,
        m.ImagePath,
        m.RequiresPrescription,
        m.DEASchedule,
        m.UAEClassification,
        m.IsTaxable,
        m.PriceIncludesTax,
        m.IsActive,
        c.CategoryId,
        c.CategoryName
      FROM Medicines m
      LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
      WHERE m.MedicineId = ? AND m.BusinessId = ?
    `, [medicineId, businessId]);

    if (medicines.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Medicine not found or does not belong to your business'
      });
    }

    const medicine = medicines[0];

    res.json({
      success: true,
      message: 'Medicine updated successfully',
      data: {
        id: medicine.MedicineId,
        businessId: medicine.BusinessId,
        name: medicine.Name,
        description: medicine.Description,
        price: parseFloat(medicine.Price),
        stock: medicine.Stock,
        purchaseUnit: medicine.PurchaseUnit || 'Box',
        baseUnit: medicine.BaseUnit || 'Piece',
        unitsPerPack: parseInt(medicine.UnitsPerPack, 10) || 1,
        expiryDate: medicine.ExpiryDate,
        manufacturer: medicine.Manufacturer,
        imagePath: medicine.ImagePath,
        requiresPrescription: Boolean(medicine.RequiresPrescription),
        deaSchedule: medicine.DEASchedule || 'None',
        uaeClassification: medicine.UAEClassification || 'OTC',
        isTaxable: Boolean(medicine.IsTaxable !== 0),
        priceIncludesTax: Boolean(medicine.PriceIncludesTax !== 0),
        isActive: Boolean(medicine.IsActive),
        category: medicine.CategoryId ? {
          id: medicine.CategoryId,
          name: medicine.CategoryName
        } : null
      }
    });

  } catch (error) {
    console.error('Update medicine error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Delete medicine (business owner or SUPER_ADMIN only, with tenant isolation)
router.delete('/:id', authenticateToken, requireTenant, requireBusinessOwnerAccess, async (req, res) => {
  try {
    const medicineId = req.params.id;

    // Get businessId from authenticated user
    const businessId = resolveBusinessId(req);

    // Check if medicine exists and belongs to the business
    const medicines = await dbQuery(
      'SELECT MedicineId FROM Medicines WHERE MedicineId = ? AND BusinessId = ?', 
      [medicineId, businessId]
    );
    if (medicines.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Medicine not found or does not belong to your business'
      });
    }

    // Soft delete by setting IsActive to false
    await dbQuery(
      'UPDATE Medicines SET IsActive = FALSE, UpdatedAt = CURRENT_TIMESTAMP WHERE MedicineId = ? AND BusinessId = ?', 
      [medicineId, businessId]
    );

    res.json({
      success: true,
      message: 'Medicine deleted successfully'
    });

  } catch (error) {
    console.error('Delete medicine error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Upload medicine image (business owner or SUPER_ADMIN only, with tenant isolation)
router.post('/:id/image', authenticateToken, requireTenant, requireBusinessOwnerAccess, uploadSingle('medicineImage'), async (req, res) => {
  try {
    const medicineId = req.params.id;

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided'
      });
    }

    // Get businessId from authenticated user
    const businessId = resolveBusinessId(req);

    // Check if medicine exists and belongs to the business
    const medicines = await dbQuery(
      'SELECT MedicineId FROM Medicines WHERE MedicineId = ? AND BusinessId = ?', 
      [medicineId, businessId]
    );
    if (medicines.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Medicine not found or does not belong to your business'
      });
    }

    // Update medicine with image path
    const imagePath = req.file.path.replace(/\\/g, '/');
    await dbQuery(
      'UPDATE Medicines SET ImagePath = ?, UpdatedAt = CURRENT_TIMESTAMP WHERE MedicineId = ? AND BusinessId = ?', 
      [imagePath, medicineId, businessId]
    );

    res.json({
      success: true,
      message: 'Medicine image uploaded successfully',
      data: {
        imagePath: imagePath
      }
    });

  } catch (error) {
    console.error('Upload medicine image error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

module.exports = router;
