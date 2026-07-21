ALTER TABLE boardcall_users
  ADD COLUMN IF NOT EXISTS gender TEXT;

ALTER TABLE boardcall_users
  DROP CONSTRAINT IF EXISTS boardcall_users_gender_check;

ALTER TABLE boardcall_users
  ADD CONSTRAINT boardcall_users_gender_check
  CHECK (gender IS NULL OR gender IN ('male', 'female'));
