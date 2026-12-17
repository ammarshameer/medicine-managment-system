const express = require('express');
const path = require('path');
const fs = require('fs');
const { body, query, validationResult } = require('express-validator');
const { query: dbQuery } = require('../config/database');
const { authenticateToken, requireTenant, requireBusinessAccess, requireCustomer, isPlatformAdmin, resolveBusinessId } = require('../middleware/auth');
const { uploadSingle } = require('../middleware/upload');
const router = express.Router();

// Get user's prescriptions (with tenant filtering)
router.get('/my-prescriptions', authenticateToken, requireTenant, [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('status').optional().isIn(['Pending', 'Approved', 'Rejected']).withMessage('Invalid status')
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
    const limit = parseInt(req.query.limit) || 10;
    const offset = (page - 1) * limit;
    const status = req.query.status;
    const userId = req.user.UserId;
    const businessId = resolveBusinessId(req);

    // Build WHERE clause with tenant filtering
    let whereClause = 'WHERE p.UserId = ? AND p.BusinessId = ?';
    const params = [userId, businessId];

    if (status) {
      whereClause += ' AND p.Status = ?';
      params.push(status);
    }

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total 
      FROM Prescriptions p 
      ${whereClause}
    `;
    const countResult = await dbQuery(countQuery, params);
    const total = countResult[0].total;

    // Get prescriptions
    const prescriptionsQuery = `
      SELECT 
        p.PrescriptionId,
        p.BusinessId,
        p.ImagePath,
        p.Status,
        p.Notes,
        p.CreatedAt,
        p.ApprovedAt,
        approver.Name as ApprovedByName
      FROM Prescriptions p
      LEFT JOIN Users approver ON p.ApprovedBy = approver.UserId
      ${whereClause}
      ORDER BY p.CreatedAt DESC
      LIMIT ? OFFSET ?
    `;
    const prescriptions = await dbQuery(prescriptionsQuery, [...params, limit, offset]);

    res.json({
      success: true,
      data: {
        prescriptions: prescriptions.map(prescription => ({
          id: prescription.PrescriptionId,
          businessId: prescription.BusinessId,
          imagePath: prescription.ImagePath,
          status: prescription.Status,
          notes: prescription.Notes,
          createdAt: prescription.CreatedAt,
          approvedAt: prescription.ApprovedAt,
          approvedBy: prescription.ApprovedByName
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
    console.error('Get prescriptions error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Upload new prescription (with tenant filtering)
router.post('/', authenticateToken, requireTenant, requireCustomer, uploadSingle('prescription'), [
  body('notes').optional().trim().isLength({ max: 500 }).withMessage('Notes too long'),
  body('prescriberName').optional().trim().isLength({ max: 120 }).withMessage('Prescriber name too long'),
  body('prescriberLicense').optional().trim().isLength({ max: 80 }).withMessage('Prescriber license too long'),
  body('expiresAt').optional({ checkFalsy: true }).isISO8601().withMessage('Valid expiry date required'),
  body('maxRefills').optional().isInt({ min: 0, max: 12 }).withMessage('maxRefills must be between 0 and 12')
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

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No prescription image provided'
      });
    }

    const userId = req.user.UserId;
    const businessId = resolveBusinessId(req);
    const { notes, prescriberName, prescriberLicense, expiresAt, maxRefills } = req.body;
    const imagePath = req.file.path.replace(/\\/g, '/');

    if (!businessId) {
      return res.status(400).json({
        success: false,
        message: 'Business ID is required'
      });
    }

    const parsedExpiresAt = expiresAt ? new Date(expiresAt) : null;
    const parsedMaxRefills = maxRefills !== undefined && maxRefills !== '' ? parseInt(maxRefills, 10) : 0;

    // Insert prescription with businessId & USA/UAE lifecycle metadata
    const result = await dbQuery(`
      INSERT INTO Prescriptions (BusinessId, UserId, ImagePath, Notes, PrescriberName, PrescriberLicense, ExpiresAt, MaxRefills)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [businessId, userId, imagePath, notes || null, prescriberName || null, prescriberLicense || null, parsedExpiresAt, parsedMaxRefills]);

    // Get the created prescription
    const prescriptions = await dbQuery(`
      SELECT PrescriptionId, BusinessId, ImagePath, Status, Notes, PrescriberName, PrescriberLicense, ExpiresAt, MaxRefills, RefillsUsed, CreatedAt
      FROM Prescriptions 
      WHERE PrescriptionId = ?
    `, [result.insertId]);

    const prescription = prescriptions[0];

    res.status(201).json({
      success: true,
      message: 'Prescription uploaded successfully',
      data: {
        id: prescription.PrescriptionId,
        businessId: prescription.BusinessId,
        imagePath: prescription.ImagePath,
        status: prescription.Status,
        notes: prescription.Notes,
        prescriberName: prescription.PrescriberName,
        prescriberLicense: prescription.PrescriberLicense,
        expiresAt: prescription.ExpiresAt,
        maxRefills: prescription.MaxRefills,
        refillsUsed: prescription.RefillsUsed,
        createdAt: prescription.CreatedAt
      }
    });

  } catch (error) {
    console.error('Upload prescription error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Get single prescription by ID (with tenant filtering)
router.get('/:id', authenticateToken, requireTenant, async (req, res) => {
  try {
    const prescriptionId = req.params.id;
    const userId = req.user.UserId;
    const businessId = resolveBusinessId(req);

    // Build WHERE clause with tenant filtering
    let whereClause = 'WHERE p.PrescriptionId = ?';
    const params = [prescriptionId];

    if (req.user.Role === 'CUSTOMER') {
      whereClause += ' AND p.UserId = ?';
      params.push(userId);
    }
    if (businessId) {
      whereClause += ' AND p.BusinessId = ?';
      params.push(businessId);
    }

    const prescriptions = await dbQuery(`
      SELECT 
        p.PrescriptionId,
        p.BusinessId,
        p.ImagePath,
        p.Status,
        p.Notes,
        p.CreatedAt,
        p.ApprovedAt,
        p.ApprovedBy,
        approver.Name as ApprovedByName
      FROM Prescriptions p
      LEFT JOIN Users approver ON p.ApprovedBy = approver.UserId
      ${whereClause}
    `, params);

    if (prescriptions.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Prescription not found'
      });
    }

    const prescription = prescriptions[0];

    res.json({
      success: true,
      data: {
        id: prescription.PrescriptionId,
        businessId: prescription.BusinessId,
        imagePath: prescription.ImagePath,
        status: prescription.Status,
        notes: prescription.Notes,
        createdAt: prescription.CreatedAt,
        approvedAt: prescription.ApprovedAt,
        approvedBy: prescription.ApprovedByName
      }
    });

  } catch (error) {
    console.error('Get prescription error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Get all prescriptions (business owner/staff only with tenant filtering)
router.get('/admin/all', authenticateToken, requireTenant, requireBusinessAccess, [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('status').optional().isIn(['Pending', 'Approved', 'Rejected']).withMessage('Invalid status'),
  query('userId').optional().isInt().withMessage('Invalid user ID')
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
    const status = req.query.status;
    const userId = req.query.userId;
    const businessId = resolveBusinessId(req);

    // Build WHERE clause with tenant filtering
    let whereClause = 'WHERE 1=1';
    const params = [];

    if (businessId) {
      whereClause += ' AND p.BusinessId = ?';
      params.push(businessId);
    }

    if (status) {
      whereClause += ' AND p.Status = ?';
      params.push(status);
    }

    if (userId) {
      whereClause += ' AND p.UserId = ?';
      params.push(userId);
    }

    // Get total count
    const countQuery = `
      SELECT COUNT(*) as total 
      FROM Prescriptions p 
      ${whereClause}
    `;
    const countResult = await dbQuery(countQuery, params);
    const total = countResult[0].total;

    // Get prescriptions with user info
    const prescriptionsQuery = `
      SELECT 
        p.PrescriptionId,
        p.BusinessId,
        p.ImagePath,
        p.Status,
        p.Notes,
        p.CreatedAt,
        p.ApprovedAt,
        u.UserId,
        u.Name as UserName,
        u.Email,
        approver.Name as ApprovedByName
      FROM Prescriptions p
      JOIN Users u ON p.UserId = u.UserId
      LEFT JOIN Users approver ON p.ApprovedBy = approver.UserId
      ${whereClause}
      ORDER BY p.CreatedAt DESC
      LIMIT ? OFFSET ?
    `;
    const prescriptions = await dbQuery(prescriptionsQuery, [...params, limit, offset]);

    res.json({
      success: true,
      data: {
        prescriptions: prescriptions.map(prescription => ({
          id: prescription.PrescriptionId,
          businessId: prescription.BusinessId,
          imagePath: prescription.ImagePath,
          status: prescription.Status,
          notes: prescription.Notes,
          createdAt: prescription.CreatedAt,
          approvedAt: prescription.ApprovedAt,
          user: {
            id: prescription.UserId,
            name: prescription.UserName,
            email: prescription.Email
          },
          approvedBy: prescription.ApprovedByName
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
    console.error('Get all prescriptions error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Approve/Reject prescription (business owner/staff only with tenant filtering)
router.patch('/:id/status', authenticateToken, requireTenant, requireBusinessAccess, [
  body('status').isIn(['Approved', 'Rejected']).withMessage('Invalid status'),
  body('notes').optional().trim().isLength({ max: 500 }).withMessage('Notes too long'),
  body('prescriberName').optional().trim().isLength({ max: 120 }),
  body('prescriberLicense').optional().trim().isLength({ max: 80 }),
  body('expiresAt').optional({ checkFalsy: true }).isISO8601().withMessage('Valid expiry date required'),
  body('maxRefills').optional().isInt({ min: 0, max: 12 }).withMessage('maxRefills must be between 0 and 12')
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

    const prescriptionId = req.params.id;
    const { status, notes, prescriberName, prescriberLicense, expiresAt, maxRefills } = req.body;
    const approvedBy = req.user.UserId;
    const businessId = resolveBusinessId(req);

    // Get prescription with tenant filtering
    let whereClause = 'WHERE PrescriptionId = ?';
    const queryParams = [prescriptionId];

    if (businessId) {
      whereClause += ' AND BusinessId = ?';
      queryParams.push(businessId);
    }

    const prescriptions = await dbQuery(`SELECT PrescriptionId, Status, BusinessId FROM Prescriptions ${whereClause}`, queryParams);
    if (prescriptions.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Prescription not found'
      });
    }

    // Check if prescription is already processed
    if (prescriptions[0].Status !== 'Pending') {
      return res.status(400).json({
        success: false,
        message: 'Prescription has already been processed'
      });
    }

    // Update prescription status
    const updateFields = ['Status = ?', 'ApprovedBy = ?', 'ApprovedAt = CURRENT_TIMESTAMP'];
    const updateParams = [status, approvedBy];

    if (notes !== undefined) {
      updateFields.push('Notes = ?');
      updateParams.push(notes);
    }
    if (prescriberName !== undefined) {
      updateFields.push('PrescriberName = ?');
      updateParams.push(prescriberName || null);
    }
    if (prescriberLicense !== undefined) {
      updateFields.push('PrescriberLicense = ?');
      updateParams.push(prescriberLicense || null);
    }
    if (expiresAt !== undefined) {
      updateFields.push('ExpiresAt = ?');
      updateParams.push(expiresAt ? new Date(expiresAt) : null);
    }
    if (maxRefills !== undefined) {
      updateFields.push('MaxRefills = ?');
      updateParams.push(parseInt(maxRefills, 10) || 0);
    }

    updateParams.push(prescriptionId);

    await dbQuery(`
      UPDATE Prescriptions 
      SET ${updateFields.join(', ')}, UpdatedAt = CURRENT_TIMESTAMP 
      WHERE PrescriptionId = ?
    `, updateParams);

    res.json({
      success: true,
      message: `Prescription ${status.toLowerCase()} successfully`
    });

  } catch (error) {
    console.error('Update prescription status error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
});

// Secure authenticated prescription file download (HIPAA / UAE health data privacy)
router.get('/:id/file', authenticateToken, requireTenant, async (req, res) => {
  try {
    const prescriptionId = parseInt(req.params.id, 10);
    if (!Number.isInteger(prescriptionId) || prescriptionId <= 0) {
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }

    const rows = await dbQuery(
      'SELECT PrescriptionId, BusinessId, UserId, ImagePath FROM Prescriptions WHERE PrescriptionId = ?',
      [prescriptionId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Prescription not found' });
    }

    const rx = rows[0];
    const scopedBusinessId = resolveBusinessId(req);
    if (!isPlatformAdmin(req.user) && Number(rx.BusinessId) !== Number(scopedBusinessId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    if (req.user.Role === 'CUSTOMER' && Number(rx.UserId) !== Number(req.user.UserId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const absPath = path.resolve(rx.ImagePath);
    const uploadsRoot = path.resolve('uploads', 'prescriptions');
    if (!absPath.startsWith(uploadsRoot) || !fs.existsSync(absPath)) {
      return res.status(404).json({ success: false, message: 'Prescription file not found' });
    }

    return res.sendFile(absPath);
  } catch (error) {
    console.error('Get prescription file error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

module.exports = router;
