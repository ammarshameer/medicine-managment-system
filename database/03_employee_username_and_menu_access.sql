-- Adds Username (for employee username/password login) and MenuAccess (JSON array
-- of BO-granted menu keys) to Users. Safe to re-run (idempotent on MySQL 8).
USE mms_db;

SET @has_username = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'Username'
);
SET @sql_username = IF(
  @has_username = 0,
  'ALTER TABLE Users ADD COLUMN Username VARCHAR(60) NULL AFTER Email',
  'SELECT 1'
);
PREPARE stmt FROM @sql_username;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_username_idx = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND INDEX_NAME = 'unique_username'
);
SET @sql_username_idx = IF(
  @has_username_idx = 0,
  'ALTER TABLE Users ADD UNIQUE KEY unique_username (Username)',
  'SELECT 1'
);
PREPARE stmt FROM @sql_username_idx;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_menu_access = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'MenuAccess'
);
SET @sql_menu_access = IF(
  @has_menu_access = 0,
  'ALTER TABLE Users ADD COLUMN MenuAccess JSON NULL AFTER Role',
  'SELECT 1'
);
PREPARE stmt FROM @sql_menu_access;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

