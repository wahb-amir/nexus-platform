CREATE TABLE IF NOT EXISTS session_refresh_token_history (
    refresh_token_hash CHAR(64) PRIMARY KEY,
    sid UUID NOT NULL REFERENCES sessions(sid) ON DELETE CASCADE,
    consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT session_refresh_token_history_hash_format
        CHECK (refresh_token_hash ~ '^[0-9a-fA-F]{64}$')
);

CREATE INDEX IF NOT EXISTS session_refresh_token_history_sid_idx
    ON session_refresh_token_history (sid);
