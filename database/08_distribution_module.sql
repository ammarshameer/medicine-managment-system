-- Adds Pharmaceutical Distribution & Wholesale module tables and columns:
-- 1. MedicineBatches (Batch/Lot # & FEFO multi-expiry tracking)
-- 2. CustomerLedger (B2B Accounts Receivable: Invoice debits & Payment/CreditNote credits)
-- 3. Users credit terms (CreditLimit, CreditDays, CurrentBalance)
-- 4. Medicines.TradePrice (Wholesale TP vs Retail MRP)
-- 5. OrderItems (BatchNumber, BatchExpiry, BonusQuantity for 10+1 free schemes)
-- 6. PurchaseOrderItems (BatchNumber, ExpiryDate for automatic batch creation on PO receive)
-- 7. Orders (IsWholesale, PaidAmount, DueAmount, DueDate)
-- Safe to re-run (idempotent on MySQL 8).
USE mms_db;

CREATE TABLE IF NOT EXISTS MedicineBatches (
    BatchId INT AUTO_INCREMENT PRIMARY KEY,
    BusinessId INT NOT NULL,
    MedicineId INT NOT NULL,
    BatchNumber VARCHAR(60) NOT NULL,
    ExpiryDate DATE NOT NULL,
    QuantityReceived INT NOT NULL DEFAULT 0,
    QuantityRemaining INT NOT NULL DEFAULT 0,
    UnitCost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    PurchaseOrderId INT NULL,
    CreatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UpdatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_batch_business FOREIGN KEY (BusinessId) REFERENCES Businesses(BusinessId) ON DELETE CASCADE,
    CONSTRAINT fk_batch_medicine FOREIGN KEY (MedicineId) REFERENCES Medicines(MedicineId) ON DELETE CASCADE,
    INDEX idx_batch_fefo (BusinessId, MedicineId, ExpiryDate),
    INDEX idx_batch_number (BusinessId, BatchNumber)
);

CREATE TABLE IF NOT EXISTS CustomerLedger (
    LedgerId INT AUTO_INCREMENT PRIMARY KEY,
    BusinessId INT NOT NULL,
    UserId INT NOT NULL,
    OrderId INT NULL,
    EntryType ENUM('Invoice', 'Payment', 'CreditNote', 'Adjustment') NOT NULL,
    Debit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    Credit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    BalanceAfter DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    PaymentMethod VARCHAR(50) NULL,
    ReferenceNo VARCHAR(80) NULL,
    Notes TEXT NULL,
    CreatedBy INT NULL,
    CreatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ledger_business FOREIGN KEY (BusinessId) REFERENCES Businesses(BusinessId) ON DELETE CASCADE,
    CONSTRAINT fk_ledger_user FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE,
    INDEX idx_ledger_customer (BusinessId, UserId, CreatedAt)
);

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'CreditLimit');
SET @s = IF(@c = 0, 'ALTER TABLE Users ADD COLUMN CreditLimit DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER IsActive', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'CreditDays');
SET @s = IF(@c = 0, 'ALTER TABLE Users ADD COLUMN CreditDays INT NOT NULL DEFAULT 0 AFTER CreditLimit', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'CurrentBalance');
SET @s = IF(@c = 0, 'ALTER TABLE Users ADD COLUMN CurrentBalance DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER CreditDays', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Medicines' AND COLUMN_NAME = 'TradePrice');
SET @s = IF(@c = 0, 'ALTER TABLE Medicines ADD COLUMN TradePrice DECIMAL(10,2) NULL AFTER Price', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'OrderItems' AND COLUMN_NAME = 'BatchNumber');
SET @s = IF(@c = 0, 'ALTER TABLE OrderItems ADD COLUMN BatchNumber VARCHAR(60) NULL AFTER PriceIncludesTax', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'OrderItems' AND COLUMN_NAME = 'BatchExpiry');
SET @s = IF(@c = 0, 'ALTER TABLE OrderItems ADD COLUMN BatchExpiry DATE NULL AFTER BatchNumber', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'OrderItems' AND COLUMN_NAME = 'BonusQuantity');
SET @s = IF(@c = 0, 'ALTER TABLE OrderItems ADD COLUMN BonusQuantity INT NOT NULL DEFAULT 0 AFTER Quantity', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'PurchaseOrderItems' AND COLUMN_NAME = 'BatchNumber');
SET @s = IF(@c = 0, 'ALTER TABLE PurchaseOrderItems ADD COLUMN BatchNumber VARCHAR(60) NULL AFTER UnitsPerPack', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'PurchaseOrderItems' AND COLUMN_NAME = 'ExpiryDate');
SET @s = IF(@c = 0, 'ALTER TABLE PurchaseOrderItems ADD COLUMN ExpiryDate DATE NULL AFTER BatchNumber', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'IsWholesale');
SET @s = IF(@c = 0, 'ALTER TABLE Orders ADD COLUMN IsWholesale BOOLEAN NOT NULL DEFAULT FALSE AFTER Source', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'PaidAmount');
SET @s = IF(@c = 0, 'ALTER TABLE Orders ADD COLUMN PaidAmount DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER TotalAmount', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'DueAmount');
SET @s = IF(@c = 0, 'ALTER TABLE Orders ADD COLUMN DueAmount DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER PaidAmount', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'DueDate');
SET @s = IF(@c = 0, 'ALTER TABLE Orders ADD COLUMN DueDate DATE NULL AFTER DueAmount', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

