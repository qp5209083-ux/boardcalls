CREATE TABLE IF NOT EXISTS boardcall_users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  username TEXT,
  avatar TEXT,
  rating INTEGER NOT NULL DEFAULT 1200 CHECK (rating >= 100),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_users_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT boardcall_users_email_unique UNIQUE (email)
);

CREATE UNIQUE INDEX IF NOT EXISTS boardcall_users_username_lower_unique
  ON boardcall_users (lower(username)) WHERE username IS NOT NULL;
CREATE INDEX IF NOT EXISTS boardcall_users_rating_idx ON boardcall_users (rating DESC);

CREATE TABLE IF NOT EXISTS boardcall_pending_accounts (
  email TEXT PRIMARY KEY,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS boardcall_sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  remember BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS boardcall_sessions_user_idx ON boardcall_sessions (user_id);
CREATE INDEX IF NOT EXISTS boardcall_sessions_expiry_idx ON boardcall_sessions (expires_at);

CREATE TABLE IF NOT EXISTS boardcall_password_resets (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE REFERENCES boardcall_users(email) ON UPDATE CASCADE ON DELETE CASCADE,
  code_salt TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_code_salt TEXT,
  used_code_hash TEXT,
  verified_at TIMESTAMPTZ,
  proof_hash TEXT,
  proof_expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS boardcall_password_resets_expiry_idx ON boardcall_password_resets (expires_at);

CREATE TABLE IF NOT EXISTS boardcall_password_changes (
  user_id UUID PRIMARY KEY REFERENCES boardcall_users(id) ON DELETE CASCADE,
  id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL,
  code_salt TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL,
  last_sent_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_code_salt TEXT,
  used_code_hash TEXT,
  verified_at TIMESTAMPTZ,
  proof_hash TEXT,
  proof_expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS boardcall_password_changes_expiry_idx ON boardcall_password_changes (expires_at);

CREATE TABLE IF NOT EXISTS boardcall_friendships (
  id UUID PRIMARY KEY,
  user_a UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_friendships_ordered CHECK (user_a::text < user_b::text),
  CONSTRAINT boardcall_friendships_pair_unique UNIQUE (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS boardcall_friendships_user_b_idx ON boardcall_friendships (user_b);

CREATE TABLE IF NOT EXISTS boardcall_friend_requests (
  id UUID PRIMARY KEY,
  from_user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_friend_requests_distinct CHECK (from_user_id <> to_user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS boardcall_friend_requests_pending_pair_unique
  ON boardcall_friend_requests (from_user_id, to_user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS boardcall_friend_requests_receiver_idx
  ON boardcall_friend_requests (to_user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_blocks (
  id UUID PRIMARY KEY,
  blocker_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_blocks_distinct CHECK (blocker_id <> blocked_id),
  CONSTRAINT boardcall_blocks_pair_unique UNIQUE (blocker_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS boardcall_blocks_blocked_idx ON boardcall_blocks (blocked_id);

CREATE TABLE IF NOT EXISTS boardcall_notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  actor_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  actor JSONB,
  entity_id TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS boardcall_notifications_user_idx
  ON boardcall_notifications (user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_challenges (
  id UUID PRIMARY KEY,
  from_user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  settings JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  match_id TEXT,
  CONSTRAINT boardcall_challenges_distinct CHECK (from_user_id <> to_user_id)
);
CREATE INDEX IF NOT EXISTS boardcall_challenges_receiver_idx
  ON boardcall_challenges (to_user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS boardcall_challenges_sender_idx
  ON boardcall_challenges (from_user_id, status, expires_at);

CREATE TABLE IF NOT EXISTS boardcall_games (
  id TEXT PRIMARY KEY,
  white_user_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  black_user_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  players JSONB NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 60),
  mode TEXT NOT NULL CHECK (mode IN ('chat', 'call')),
  rated BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  winner TEXT CHECK (winner IS NULL OR winner IN ('w', 'b')),
  moves JSONB NOT NULL DEFAULT '[]'::jsonb,
  clocks JSONB NOT NULL DEFAULT '{}'::jsonb,
  rating_changes JSONB NOT NULL DEFAULT '{"w":0,"b":0}'::jsonb,
  analysis JSONB,
  created_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS boardcall_games_white_idx ON boardcall_games (white_user_id, completed_at DESC);
CREATE INDEX IF NOT EXISTS boardcall_games_black_idx ON boardcall_games (black_user_id, completed_at DESC);
CREATE INDEX IF NOT EXISTS boardcall_games_completed_idx ON boardcall_games (completed_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_practice_games (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  player_color TEXT NOT NULL CHECK (player_color IN ('w', 'b')),
  bot JSONB NOT NULL,
  minutes INTEGER CHECK (minutes IS NULL OR minutes BETWEEN 1 AND 60),
  no_timer BOOLEAN NOT NULL DEFAULT FALSE,
  assistance JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL,
  winner TEXT CHECK (winner IS NULL OR winner IN ('w', 'b')),
  moves JSONB NOT NULL DEFAULT '[]'::jsonb,
  clocks JSONB NOT NULL DEFAULT '{}'::jsonb,
  analysis JSONB,
  created_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS boardcall_practice_games_user_idx
  ON boardcall_practice_games (user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_reports (
  id UUID PRIMARY KEY,
  reporter_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  target_user_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  game_id TEXT,
  category TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS boardcall_reports_status_idx ON boardcall_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS boardcall_reports_target_idx ON boardcall_reports (target_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_legacy_imports (
  source_sha256 TEXT PRIMARY KEY,
  report JSONB NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
