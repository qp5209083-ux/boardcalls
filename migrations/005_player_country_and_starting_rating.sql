ALTER TABLE boardcall_users
  ADD COLUMN IF NOT EXISTS country_code TEXT;

ALTER TABLE boardcall_users
  DROP CONSTRAINT IF EXISTS boardcall_users_country_code_check;

ALTER TABLE boardcall_users
  ADD CONSTRAINT boardcall_users_country_code_check
  CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$');

ALTER TABLE boardcall_users
  ALTER COLUMN rating SET DEFAULT 400;
