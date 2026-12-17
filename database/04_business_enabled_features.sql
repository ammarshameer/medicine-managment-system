-- Adds EnabledFeatures JSON NULL to Businesses so Super Admin can control
-- which feature menus are enabled for each Business Owner (and their staff).
-- NULL means all features enabled (backwards compatible with existing tenants).
USE mms_db;

SET @has_enabled_features = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Businesses' AND COLUMN_NAME = 'EnabledFeatures'
);
SET @sql_enabled_features = IF(
  @has_enabled_features = 0,
  'ALTER TABLE Businesses ADD COLUMN EnabledFeatures JSON NULL AFTER SubscriptionPlan',
  'SELECT 1'
);
PREPARE stmt FROM @sql_enabled_features;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

