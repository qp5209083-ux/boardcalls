-- Repair migration for deployments where the optional chat/moderation schema was
-- created outside the migration ledger or only part of the schema exists.
-- Every statement is data-preserving and safe to rerun.

ALTER TABLE boardcall_users
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user'
  CHECK (role IN ('user', 'moderator', 'admin', 'owner'));

ALTER TABLE boardcall_users
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active'
  CHECK (account_status IN ('active', 'suspended', 'permanently_banned'));

CREATE UNIQUE INDEX IF NOT EXISTS boardcall_users_single_owner_idx
  ON boardcall_users (role) WHERE role = 'owner';

UPDATE boardcall_users
SET role = 'owner', updated_at = now()
WHERE email = 'mm4329824@gmail.com'
  AND NOT EXISTS (SELECT 1 FROM boardcall_users WHERE role = 'owner');

CREATE TABLE IF NOT EXISTS boardcall_conversations (
  id UUID PRIMARY KEY,
  user_a UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  last_message_at TIMESTAMPTZ,
  CONSTRAINT boardcall_conversations_ordered CHECK (user_a::text < user_b::text),
  CONSTRAINT boardcall_conversations_pair_unique UNIQUE (user_a, user_b)
);
CREATE INDEX IF NOT EXISTS boardcall_conversations_user_b_idx
  ON boardcall_conversations (user_b, last_message_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_direct_messages (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES boardcall_conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_direct_messages_distinct CHECK (sender_id <> receiver_id)
);
CREATE INDEX IF NOT EXISTS boardcall_direct_messages_conversation_idx
  ON boardcall_direct_messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS boardcall_direct_messages_receiver_idx
  ON boardcall_direct_messages (receiver_id, created_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_message_reads (
  id UUID PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES boardcall_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT boardcall_message_reads_unique UNIQUE (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS boardcall_message_reads_user_idx
  ON boardcall_message_reads (user_id, last_read_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_bans (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE CASCADE,
  admin_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  permanent BOOLEAN NOT NULL DEFAULT FALSE,
  related_report_id UUID REFERENCES boardcall_reports(id) ON DELETE SET NULL,
  ended_at TIMESTAMPTZ,
  ended_by UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS boardcall_bans_one_active_user_idx
  ON boardcall_bans (user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS boardcall_bans_history_idx
  ON boardcall_bans (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS boardcall_moderation_actions (
  id UUID PRIMARY KEY,
  admin_id UUID NOT NULL REFERENCES boardcall_users(id) ON DELETE RESTRICT,
  target_user_id UUID REFERENCES boardcall_users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  reason TEXT,
  duration_ms BIGINT,
  expires_at TIMESTAMPTZ,
  related_report_id UUID REFERENCES boardcall_reports(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS boardcall_moderation_actions_target_idx
  ON boardcall_moderation_actions (target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS boardcall_moderation_actions_admin_idx
  ON boardcall_moderation_actions (admin_id, created_at DESC);

DROP RULE IF EXISTS boardcall_moderation_actions_no_update ON boardcall_moderation_actions;
DROP RULE IF EXISTS boardcall_moderation_actions_no_delete ON boardcall_moderation_actions;
CREATE OR REPLACE FUNCTION boardcall_prevent_moderation_action_mutation() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''boardcall_moderation_actions is append-only'' USING ERRCODE = ''55000''; END;';
DROP TRIGGER IF EXISTS boardcall_moderation_actions_immutable ON boardcall_moderation_actions;
CREATE TRIGGER boardcall_moderation_actions_immutable
  BEFORE UPDATE OR DELETE ON boardcall_moderation_actions
  FOR EACH ROW EXECUTE FUNCTION boardcall_prevent_moderation_action_mutation();
