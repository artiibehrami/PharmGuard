CREATE DATABASE IF NOT EXISTS pharmguard CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE pharmguard;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  role ENUM('manufacturer', 'distributor', 'pharmacy', 'regulator') NOT NULL,
  email VARCHAR(120) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_code VARCHAR(50) UNIQUE NOT NULL,
  drug_name VARCHAR(150) NOT NULL,
  manufacturer_name VARCHAR(150) NOT NULL,
  expiry_date DATE NOT NULL,
  tar_id VARCHAR(120) NOT NULL,
  current_version INT DEFAULT 1,
  current_status ENUM('PRODUCED', 'IN_TRANSIT', 'IN_PHARMACY', 'DISPENSED', 'RECALLED') DEFAULT 'PRODUCED',
  qr_data TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS batch_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  version_number INT NOT NULL,
  actor_role VARCHAR(50) NOT NULL,
  actor_name VARCHAR(120) NOT NULL,
  action_type VARCHAR(50) NOT NULL,
  payload_json JSON NOT NULL,
  sha256_hash VARCHAR(64) NOT NULL,
  tar_id VARCHAR(120) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS scan_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_code VARCHAR(50) NOT NULL,
  result_status ENUM('VERIFIED', 'RECALLED', 'TAMPERED', 'NOT_FOUND') NOT NULL,
  scanned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO users (name, role, email, password_hash) VALUES
('TrePharm Kosova', 'manufacturer', 'prodhuesi@pharmguard.test', '123456'),
('MediLogistik SHPK', 'distributor', 'distributori@pharmguard.test', '123456'),
('Barnatorja Qendra', 'pharmacy', 'farmacia@pharmguard.test', '123456'),
('Agjencia e Barnave (AKPPM)', 'regulator', 'inspektori@pharmguard.test', '123456');
