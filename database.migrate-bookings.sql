-- Run once on an existing Motorly database to add service booking requests.
-- This creates a separate table and does not delete vehicles or service history.
CREATE TABLE IF NOT EXISTS service_bookings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  brand VARCHAR(80) NOT NULL,
  model VARCHAR(80) NOT NULL,
  plate VARCHAR(24) NOT NULL,
  vehicle_year SMALLINT UNSIGNED NOT NULL,
  service_id VARCHAR(64) NOT NULL,
  service_name VARCHAR(120) NOT NULL,
  estimate_cost DECIMAL(10,2) UNSIGNED NOT NULL,
  requested_date DATE NOT NULL,
  requested_time TIME NOT NULL,
  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(40) NOT NULL,
  preferred_area VARCHAR(120) NOT NULL DEFAULT '',
  notes TEXT NOT NULL,
  status ENUM('pending', 'confirmed', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY bookings_user_created (user_id, created_at),
  CONSTRAINT bookings_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
