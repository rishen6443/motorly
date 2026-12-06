ALTER TABLE reviews
  DROP FOREIGN KEY reviews_user_fk;

ALTER TABLE reviews
  MODIFY user_id BIGINT UNSIGNED NULL;

ALTER TABLE reviews
  ADD CONSTRAINT reviews_user_fk
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL;
