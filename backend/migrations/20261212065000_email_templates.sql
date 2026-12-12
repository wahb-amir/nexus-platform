CREATE TABLE email_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,

    subject VARCHAR(255) NOT NULL,
    html_content TEXT,
    text_content TEXT,

    CHECK ((html_content IS NULL) <> (text_content IS NULL)),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (name, version)
);