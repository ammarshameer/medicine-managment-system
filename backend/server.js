const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { query } = require('./config/database');
const { authenticateToken, isPlatformAdmin, resolveBusinessId } = require('./middleware/auth');

const authRoutes = require('./routes/auth');
const medicineRoutes = require('./routes/medicines');
const orderRoutes = require('./routes/orders');
const userRoutes = require('./routes/users');
const adminRoutes = require('./routes/admin');
const categoryRoutes = require('./routes/categories');
const prescriptionRoutes = require('./routes/prescriptions');
const superAdminRoutes = require('./routes/super-admin');
const vendorRoutes = require('./routes/vendors');
const purchaseOrderRoutes = require('./routes/purchase-orders');
const hrmsRoutes = require('./routes/hrms');
const paymentRoutes = require('./routes/payments');
const distributionRoutes = require('./routes/distribution');

const app = express();

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? ['https://yourdomain.com'] 
    : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:19006'],
  credentials: true
}));

// Rate limiting with default fallbacks
const limiter = rateLimit({
  windowMs: (parseInt(process.env.RATE_LIMIT_WINDOW, 10) || 15) * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 1000, // limit each IP per windowMs
  message: 'Too many requests from this IP, please try again later.'
});
app.use('/api/', limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Protected prescription uploads (PHI - requires authentication & tenant/owner verification)
app.get('/uploads/prescriptions/:filename', authenticateToken, async (req, res) => {
  try {
    const filename = path.basename(req.params.filename);
    const expectedPath = `uploads/prescriptions/${filename}`;
    const rows = await query(
      'SELECT PrescriptionId, BusinessId, UserId, ImagePath FROM Prescriptions WHERE ImagePath = ? OR ImagePath LIKE ?',
      [expectedPath, `%/${filename}`]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Prescription file not found' });
    }

    const rx = rows[0];
    const scopedBusinessId = resolveBusinessId(req);
    if (!isPlatformAdmin(req.user) && Number(rx.BusinessId) !== Number(scopedBusinessId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    if (req.user.Role === 'CUSTOMER' && Number(rx.UserId) !== Number(req.user.UserId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const absPath = path.resolve('uploads', 'prescriptions', filename);
    if (!fs.existsSync(absPath)) {
      return res.status(404).json({ success: false, message: 'Prescription file not found' });
    }
    return res.sendFile(absPath);
  } catch (error) {
    console.error('Prescription static guard error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Block any other unauthenticated path under /uploads/prescriptions
app.use('/uploads/prescriptions', (req, res) => {
  return res.status(401).json({ success: false, message: 'Authentication required' });
});

// Static files for non-PHI uploads (medicine images, logos, profiles)
app.use('/uploads', express.static('uploads'));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/medicines', medicineRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/users', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/prescriptions', prescriptionRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/purchase-orders', purchaseOrderRoutes);
app.use('/api/hrms', hrmsRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/distribution', distributionRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({ 
    status: 'OK', 
    message: 'Medicine Management System API is running',
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ 
    success: false, 
    message: 'Route not found' 
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV}`);
});

module.exports = app;
