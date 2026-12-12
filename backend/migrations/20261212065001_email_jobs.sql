
CREATE EXTENSION IF NOT EXISTS citext;

CREATE DOMAIN email_address AS citext
    CHECK (
        VALUE ~ '^[a-zA-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$'
    );

CREATE TYPE email_job_status AS ENUM (
    'pending',
    'processing',
    'sent',
    'failed'
);

CREATE TYPE email_error_code AS ENUM (
    'TEMPLATE_NOT_FOUND',
    'TEMPLATE_RENDER_FAILED',
    'INVALID_RECIPIENT',
    'PROVIDER_RATE_LIMITED',
    'PROVIDER_UNAVAILABLE',
    'PROVIDER_REJECTED',
    'PROVIDER_AUTH_FAILED',
    'MAX_ATTEMPTS_EXCEEDED',
    'UNKNOWN'
);

CREATE TYPE email_failure_type AS ENUM (
    'retryable',
    'permanent'
);

CREATE TABLE email_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    type TEXT NOT NULL,
    recipient email_address NOT NULL,

    template_id UUID NOT NULL
        REFERENCES email_templates(id)
        ON DELETE RESTRICT,

    payload JSONB NOT NULL DEFAULT '{}'::jsonb,

    -- Job lifecycle
    status email_job_status NOT NULL DEFAULT 'pending',

    -- Idempotency
    idempotency_key TEXT NOT NULL UNIQUE,

    -- Retry management
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Error handling
    error_code email_error_code,
    failure_type email_failure_type,
    last_error TEXT,

    -- Worker lease
    worker_id TEXT,
    locked_until TIMESTAMPTZ,

    -- Resend tracking
    provider_message_id TEXT,

    -- Timestamps
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    failed_at TIMESTAMPTZ,

    -- Constraints
    CHECK (attempts >= 0),
    CHECK (max_attempts > 0),
    CHECK (attempts <= max_attempts),

    CHECK (
        (status = 'failed' AND failed_at IS NOT NULL)
        OR
        (status <> 'failed' AND failed_at IS NULL)
    ),

    CHECK (
        (status = 'processing' AND worker_id IS NOT NULL AND locked_until IS NOT NULL)
        OR
        (status <> 'processing' AND worker_id IS NULL AND locked_until IS NULL)
    )
);

CREATE INDEX idx_email_jobs_pending
    ON email_jobs (next_attempt_at, created_at)
    WHERE status = 'pending';

CREATE INDEX idx_email_jobs_expired
    ON email_jobs (locked_until)
    WHERE status = 'processing';

CREATE INDEX idx_email_jobs_provider_message
    ON email_jobs (provider_message_id)
    WHERE provider_message_id IS NOT NULL;
