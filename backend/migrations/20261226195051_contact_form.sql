-- 1. The form itself (pointer + status)
CREATE TABLE contact_form (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES workspace_products(id) ON DELETE CASCADE,
    form_key VARCHAR(255) NOT NULL,
    active_version_id UUID, -- NULL until first version is published
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_contact_form_product_key
    ON contact_form (product_id, form_key);

-- 2. Immutable schema versions
CREATE TABLE contact_form_version (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    form_id UUID NOT NULL REFERENCES contact_form(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL,
    title VARCHAR(255) NOT NULL,         
    schema JSONB,                           -- NULL once deleted
    deleted_at TIMESTAMPTZ,                 -- NULL while active/usable
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_contact_form_version_number
        UNIQUE (form_id, version_number),

    -- Active versions MUST have a valid schema; deleted versions MUST have schema = NULL
    CONSTRAINT chk_contact_form_version_state CHECK (
        (
            deleted_at IS NULL
            AND schema IS NOT NULL
            AND jsonb_typeof(schema) = 'object'
            AND jsonb_typeof(schema -> 'fields') = 'array'
            AND jsonb_array_length(schema -> 'fields') > 0
        )
        OR (deleted_at IS NOT NULL AND schema IS NULL)
    )
);
-- 3. Link active_version_id back to the versions table
ALTER TABLE contact_form
    ADD CONSTRAINT fk_contact_form_active_version
    FOREIGN KEY (active_version_id)
    REFERENCES contact_form_version(id)
    ON DELETE SET NULL;