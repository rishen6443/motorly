-- Run once on existing Motorly databases to add timed reminders.
ALTER TABLE reminders
  ADD COLUMN due_time TIME NULL AFTER due_date;
