CREATE TABLE contact_form_submission (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES workspace_products(id) ON DELETE CASCADE,
    form_version_id UUID REFERENCES contact_form_version(id) ON DELETE NO ACTION,
    contents JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_contact_form_submission_contents_object
        CHECK (jsonb_typeof(contents) = 'object')
);

CREATE INDEX idx_contact_submission_product_created
    ON contact_form_submission (product_id, created_at DESC);