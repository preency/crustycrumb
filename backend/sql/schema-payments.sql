-- M-Pesa payments (run once: mysql -u root crustycrumb < schema-payments.sql).
-- Also switches orders.payment_status to include 'pending'.

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_ref VARCHAR(20) NOT NULL,
  checkout_request_id VARCHAR(64) NULL,
  merchant_request_id VARCHAR(64) NULL,
  phone VARCHAR(32) NOT NULL,
  amount INT NOT NULL,
  result_code INT NULL,
  result_desc VARCHAR(255) NULL,
  mpesa_receipt VARCHAR(32) NULL,
  status ENUM('pending','success','failed') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_payments_order (order_ref),
  INDEX idx_payments_checkout (checkout_request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE orders
  MODIFY COLUMN payment_status ENUM('unpaid','pending','paid','refunded') NOT NULL DEFAULT 'unpaid';