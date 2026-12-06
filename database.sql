CREATE DATABASE IF NOT EXISTS motorly
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE motorly;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  phone VARCHAR(40) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  gender VARCHAR(16) NOT NULL DEFAULT '',
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vehicles (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  make VARCHAR(80) NOT NULL,
  model VARCHAR(80) NOT NULL,
  vehicle_year SMALLINT UNSIGNED NOT NULL,
  plate VARCHAR(24) NOT NULL,
  odometer INT UNSIGNED NOT NULL DEFAULT 0,
  color VARCHAR(60) NOT NULL DEFAULT '',
  vehicle_trim VARCHAR(100) NOT NULL DEFAULT '',
  engine VARCHAR(100) NOT NULL DEFAULT '',
  transmission VARCHAR(80) NOT NULL DEFAULT '',
  fuel_type VARCHAR(60) NOT NULL DEFAULT '',
  drivetrain VARCHAR(60) NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, id),
  KEY vehicles_user_id (user_id),
  CONSTRAINT vehicles_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_records (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  vehicle_id VARCHAR(64) NOT NULL,
  record_type ENUM('Maintenance', 'Repair') NOT NULL,
  category VARCHAR(120) NOT NULL,
  service_date DATE NOT NULL,
  odometer INT UNSIGNED NOT NULL,
  cost DECIMAL(10,2) UNSIGNED NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  workshop VARCHAR(120) NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, id),
  KEY records_user_date (user_id, service_date),
  CONSTRAINT records_vehicle_fk FOREIGN KEY (user_id, vehicle_id)
    REFERENCES vehicles (user_id, id) ON DELETE CASCADE,
  CONSTRAINT records_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reminders (
  id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  vehicle_id VARCHAR(64) NOT NULL,
  title VARCHAR(120) NOT NULL,
  due_date DATE NULL,
  due_time TIME NULL,
  target_mileage INT UNSIGNED NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, id),
  KEY reminders_user_date (user_id, due_date),
  CONSTRAINT reminders_vehicle_fk FOREIGN KEY (user_id, vehicle_id)
    REFERENCES vehicles (user_id, id) ON DELETE CASCADE,
  CONSTRAINT reminders_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  rating TINYINT UNSIGNED NOT NULL,
  review_text VARCHAR(1000) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY reviews_user_unique (user_id),
  KEY reviews_updated_at (updated_at),
  CONSTRAINT reviews_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT reviews_rating_check CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
