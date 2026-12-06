-- Run once if service_bookings already exists from an earlier Motorly booking release.
ALTER TABLE service_bookings
  ADD COLUMN plate VARCHAR(24) NOT NULL DEFAULT '' AFTER model;
