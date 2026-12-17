-- Adds ActiveIngredients (Salt) column to Medicines and a DrugSaltReference table
-- for fast deterministic Brand -> Salt lookup (Tier 1) before AI fallback (Tier 2).
-- Safe to re-run (idempotent on MySQL 8).
USE mms_db;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Medicines' AND COLUMN_NAME = 'ActiveIngredients');
SET @s = IF(@c = 0, 'ALTER TABLE Medicines ADD COLUMN ActiveIngredients VARCHAR(255) NULL AFTER Name', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Medicines' AND INDEX_NAME = 'idx_active_ingredients');
SET @s2 = IF(@idx = 0, 'ALTER TABLE Medicines ADD INDEX idx_active_ingredients (ActiveIngredients)', 'SELECT 1');
PREPARE stmt FROM @s2; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS DrugSaltReference (
    RefId INT AUTO_INCREMENT PRIMARY KEY,
    BrandName VARCHAR(160) NOT NULL,
    ActiveIngredients VARCHAR(255) NOT NULL,
    DosageForm VARCHAR(60) NULL,
    Company VARCHAR(120) NULL,
    INDEX idx_ref_brand (BrandName),
    INDEX idx_ref_salts (ActiveIngredients)
);

