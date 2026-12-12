CREATE EXTENSION IF NOT EXISTS citext;

ALTER TABLE users
    ALTER COLUMN email TYPE citext
    USING email::citext;

DROP INDEX IF EXISTS idx_email_jobs_pending;

CREATE INDEX idx_email_jobs_pending
    ON email_jobs (status, next_attempt_at)
    WHERE status = 'pending';
