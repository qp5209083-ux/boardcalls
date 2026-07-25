CREATE TABLE IF NOT EXISTS boardcall_oauth_pending (
    id UUID PRIMARY KEY,
    provider TEXT NOT NULL,
    provider_user_id TEXT NOT NULL,
    email TEXT,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS boardcall_oauth_pending_token_idx
    ON boardcall_oauth_pending (token_hash);
