-- Sessions represent a specific device/login and never store opaque refresh tokens.
CREATE TABLE IF NOT EXISTS sessions (
    sid UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash CHAR(64) NOT NULL,
    device_name TEXT,
    user_agent TEXT,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    revoked_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT sessions_refresh_token_hash_format
        CHECK (refresh_token_hash ~ '^[0-9a-fA-F]{64}$'),
    CONSTRAINT sessions_expiry_after_creation
        CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS sessions_refresh_token_hash_idx
    ON sessions (refresh_token_hash);

CREATE INDEX IF NOT EXISTS sessions_user_id_idx
    ON sessions (user_id);

CREATE INDEX IF NOT EXISTS sessions_active_idx
    ON sessions (user_id, expires_at)
    WHERE revoked_at IS NULL;
