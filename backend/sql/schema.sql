-- CrustyCrumb Bakery schema (MySQL 5.7+ / MariaDB 10.2+)
-- Run once:  mysql -u root crustycrumb < schema.sql
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(60) UNIQUE,
  name VARCHAR(160) NOT NULL,
  category ENUM('bread','pastry','cake','cookies') NOT NULL,
  description TEXT,
  price INT NOT NULL COMMENT 'whole shillings; switch to DECIMAL(10,2) if cents are needed',
  image VARCHAR(255),
  badge VARCHAR(40),
  active TINYINT(1) NOT NULL DEFAULT 1,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ref VARCHAR(20) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  type ENUM('Pickup','Delivery') NOT NULL DEFAULT 'Pickup',
  address VARCHAR(255) NULL,
  preferred_time VARCHAR(80) NULL,
  note VARCHAR(500) NULL,
  items JSON NOT NULL COMMENT 'snapshot of what was ordered',
  total INT NOT NULL COMMENT 'server-computed total in shillings',
  status ENUM('pending','confirmed','completed','cancelled') NOT NULL DEFAULT 'pending',
  payment_status ENUM('unpaid','pending','paid','refunded') NOT NULL DEFAULT 'unpaid',
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_status (status),
  INDEX idx_orders_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS inquiries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  occasion VARCHAR(60) NULL,
  date_needed DATE NULL,
  details TEXT NOT NULL,
  status ENUM('new','quoted','contacted','closed') NOT NULL DEFAULT 'new',
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_inquiries_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS newsletter (
  id INT AUTO_INCREMENT PRIMARY KEY,
  contact VARCHAR(190) UNIQUE NOT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(120) NULL,
  address VARCHAR(255) NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed the menu (matches the cards kept as offline fallback in index.html).
-- INSERT IGNORE keeps re-imports idempotent (sku is UNIQUE).
INSERT IGNORE INTO products (sku, name, category, description, price, badge) VALUES
('bread-sourdough', 'Sourdough Loaf', 'bread', 'Crusty outside, soft inside. Naturally leavened for 24 hours.', 450, 'Bestseller'),
('bread-brioche', 'Butter Brioche', 'bread', 'Rich, soft, and buttery. Perfect for breakfast or French toast.', 380, NULL),
('pastry-croissant', 'Butter Croissant', 'pastry', 'Flaky, golden layers with a rich buttery finish.', 250, 'Popular'),
('pastry-cinnamon', 'Cinnamon Roll', 'pastry', 'Warm swirls of cinnamon topped with silky vanilla glaze.', 300, NULL),
('cake-chocolate', 'Chocolate Fudge Cake', 'cake', 'Rich, moist layers with decadent chocolate ganache. 1kg.', 4500, 'Signature'),
('cake-strawberry', 'Strawberry Cream Cake', 'cake', 'Light vanilla sponge with fresh cream and strawberries. 1kg.', 4200, NULL),
('cookies-chocchip', 'Chocolate Chip Cookies (6pcs)', 'cookies', 'Crispy edges, chewy center, loaded with chocolate chips. Box of 6.', 650, NULL),
('pastry-danish', 'Fruit Danish', 'pastry', 'Buttery pastry topped with vanilla custard and fresh fruit.', 320, NULL),
('cake-redvelvet-cupcakes', 'Red Velvet Cupcakes (6pcs)', 'cake', 'Soft red velvet cupcakes with cream cheese frosting. Box of 6.', 1200, 'New'),
('bread-banana', 'Banana Bread', 'bread', 'Moist, home-style banana loaf made with ripe bananas and a hint of cinnamon.', 550, NULL);