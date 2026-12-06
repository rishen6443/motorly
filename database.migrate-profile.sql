-- Run once on existing Motorly databases to add personal profile details.
ALTER TABLE users
  ADD COLUMN phone VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN address VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN gender VARCHAR(16) NOT NULL DEFAULT '';
