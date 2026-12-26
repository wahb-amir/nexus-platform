-- Add migration script here
CREATE TABLE contact_form (
    id uuid PRIMARY KEY,
    product_id UUID NOT NULL REFERENCES workspace_products(id) ON DELETE CASCADE,
    form_key VARCHAR(255) NOT NULL,
    schema JSONB NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX idx_contact_form_product_key ON contact_form (product_id, form_key);
