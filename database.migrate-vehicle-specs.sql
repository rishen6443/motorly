-- Run once on existing Motorly databases to add optional vehicle specifications.
ALTER TABLE vehicles
  ADD COLUMN vehicle_trim VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN engine VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN transmission VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN fuel_type VARCHAR(60) NOT NULL DEFAULT '',
  ADD COLUMN drivetrain VARCHAR(60) NOT NULL DEFAULT '';
