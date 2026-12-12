-- Delivery zones: Nairobi delivery stays free, deliveries outside Nairobi
-- carry a flat fee (configurable via DELIVERY_FEE_OUTSIDE in backend/.env).
-- Idempotent: safe to re-run.

SET @exist := (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = DATABASE() AND table_name = 'orders'
               AND column_name = 'delivery_zone');
SET @sql := IF(@exist = 0,
  'ALTER TABLE orders ADD COLUMN delivery_zone VARCHAR(20) NOT NULL DEFAULT ''nairobi''',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exist := (SELECT COUNT(*) FROM information_schema.columns
               WHERE table_schema = DATABASE() AND table_name = 'orders'
               AND column_name = 'delivery_fee');
SET @sql := IF(@exist = 0,
  'ALTER TABLE orders ADD COLUMN delivery_fee INT NOT NULL DEFAULT 0',
  'DO 0');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;