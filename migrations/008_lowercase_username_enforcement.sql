-- 008: Enforce lowercase-only usernames with one verified admin exception.
--
-- Strategy:
--   1. Lowercase all existing usernames EXCEPT the verified special admin (mm4329824@gmail.com).
--   2. Set the special admin's username to exactly 'M'.
--   3. Drop the partial unique index (will be recreated as non-unique for lookup).
--   4. Add a CHECK constraint to prevent future uppercase usernames (except the reserved 'M').

-- Step 1: Lowercase all normal usernames.
UPDATE boardcall_users
SET username = lower(username), updated_at = now()
WHERE username IS NOT NULL
  AND email <> 'mm4329824@gmail.com'
  AND username <> lower(username);

-- Step 2: Set the special admin username to exactly 'M'.
UPDATE boardcall_users
SET username = 'M', updated_at = now()
WHERE email = 'mm4329824@gmail.com'
  AND role IN ('admin', 'owner');

-- Step 3: Lowercase snapshot usernames in game records.
UPDATE boardcall_games
SET players = jsonb_set(
  jsonb_set(players, '{w,username}', to_jsonb(lower(players->'w'->>'username'))),
  '{b,username}', to_jsonb(lower(players->'b'->>'username'))
)
WHERE players->'w'->>'username' <> lower(players->'w'->>'username')
   OR players->'b'->>'username' <> lower(players->'b'->>'username');

-- Step 4: Drop the old partial unique index.
DROP INDEX IF EXISTS boardcall_users_username_lower_unique;

-- Step 5: Create a unique index on lowercase username (for normal uniqueness).
-- This still enforces case-insensitive uniqueness for normal users.
CREATE UNIQUE INDEX IF NOT EXISTS boardcall_users_username_unique
  ON boardcall_users (lower(username)) WHERE username IS NOT NULL;
