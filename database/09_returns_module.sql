-- Adds PurchaseReturns (Return to Vendor / Debit Notes) and SalesReturns
-- (B2B Customer Returns / Credit Notes) for defective, near-expiry, and expired stock.
-- Safe to re-run (idempotent on MySQL 8).
USE mms_db;

CREATE TABLE IF NOT EXISTS PurchaseReturns (
    PurchaseReturnId INT AUTO_INCREMENT PRIMARY KEY,
    BusinessId INT NOT NULL,
    ReturnNumber VARCHAR(40) NOT NULL,
    VendorId INT NOT NULL,
    PurchaseOrderId INT NULL,
    MedicineId INT NOT NULL,
    BatchId INT NULL,
    BatchNumber VARCHAR(60) NULL,
    ExpiryDate DATE NULL,
    Quantity INT NOT NULL,
    UnitCost DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    TotalClaimAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    Reason ENUM('Defective / Damaged', 'Near-Expiry', 'Expired', 'Recalled', 'Wrong Item') NOT NULL DEFAULT 'Defective / Damaged',
    Status ENUM('Pending', 'Approved', 'Credited', 'Replaced', 'Rejected') NOT NULL DEFAULT 'Pending',
    Notes TEXT NULL,
    CreatedBy INT NULL,
    CreatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UpdatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_pr_business FOREIGN KEY (BusinessId) REFERENCES Businesses(BusinessId) ON DELETE CASCADE,
    CONSTRAINT fk_pr_vendor FOREIGN KEY (VendorId) REFERENCES Vendors(VendorId) ON DELETE RESTRICT,
    CONSTRAINT fk_pr_medicine FOREIGN KEY (MedicineId) REFERENCES Medicines(MedicineId) ON DELETE RESTRICT,
    INDEX idx_pr_business (BusinessId, CreatedAt),
    INDEX idx_pr_vendor (BusinessId, VendorId),
    INDEX idx_pr_status (BusinessId, Status)
);

CREATE TABLE IF NOT EXISTS SalesReturns (
    SalesReturnId INT AUTO_INCREMENT PRIMARY KEY,
    BusinessId INT NOT NULL,
    ReturnNumber VARCHAR(40) NOT NULL,
    UserId INT NOT NULL,
    OrderId INT NULL,
    MedicineId INT NOT NULL,
    BatchId INT NULL,
    BatchNumber VARCHAR(60) NULL,
    Quantity INT NOT NULL,
    UnitPrice DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    TotalCreditAmount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    ConditionStatus ENUM('Defective', 'Near-Expiry', 'Expired', 'Sellable') NOT NULL DEFAULT 'Defective',
    Restocked BOOLEAN NOT NULL DEFAULT FALSE,
    Reason VARCHAR(200) NULL,
    Notes TEXT NULL,
    CreatedBy INT NULL,
    CreatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sr_business FOREIGN KEY (BusinessId) REFERENCES Businesses(BusinessId) ON DELETE CASCADE,
    CONSTRAINT fk_sr_user FOREIGN KEY (UserId) REFERENCES Users(UserId) ON DELETE CASCADE,
    CONSTRAINT fk_sr_medicine FOREIGN KEY (MedicineId) REFERENCES Medicines(MedicineId) ON DELETE RESTRICT,
    INDEX idx_sr_business (BusinessId, CreatedAt),
    INDEX idx_sr_customer (BusinessId, UserId)
);

