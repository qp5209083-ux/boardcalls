-- 009: OAuth identity providers for Google + Apple Sign In with account linking.
--
-- Design:
--   1. Allow password_hash to be NULL for OAuth-only users.
--   2. boardcall_identity_providers pins each external login to exactly one BoardCalls account.
--   3. Uniqueness on (provider, provider_user_id) prevents duplicate provider links.
--   4. Account linking: when a provider email matches an existing user, the link row is added to that user.
--   5. Hide My Email: Apple relay addresses are accepted as-is; no cross-account guessing.

ALTER TABLE boardcall_users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TABLE boardcall_identity_providers (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
    provider_user_id TEXT NOT NULL,
    email TEXT,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT boardcall_identity_providers_user_fk
        FOREIGN KEY (user_id) REFERENCES boardcall_users(id) ON DELETE CASCADE,
    CONSTRAINT boardcall_identity_providers_provider_unique
        UNIQUE (provider, provider_user_id)
);

CREATE INDEX boardcall_identity_providers_user_idx
    ON boardcall_identity_providers (user_id);
