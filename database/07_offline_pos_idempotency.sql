-- Adds ClientRef idempotency key to Orders so offline POS sync replays
-- never duplicate orders or double-deduct stock. Safe to re-run (MySQL 8).
USE mms_db;

SET @c = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND COLUMN_NAME = 'ClientRef');
SET @s = IF(@c = 0, 'ALTER TABLE Orders ADD COLUMN ClientRef VARCHAR(80) NULL AFTER CreatedBy', 'SELECT 1');
PREPARE stmt FROM @s; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @idx = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Orders' AND INDEX_NAME = 'unique_business_client_ref');
SET @s2 = IF(@idx = 0, 'ALTER TABLE Orders ADD UNIQUE KEY unique_business_client_ref (BusinessId, ClientRef)', 'SELECT 1');
PREPARE stmt FROM @s2; EXECUTE stmt; DEALLOCATE PREPARE stmt;

