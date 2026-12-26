-- Add migration script here
CREATE TABLE workspace_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    type VARCHAR(50) NOT NULL,
    description TEXT,
    capabilities JSONB,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),  
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT workspace_products_status_valid CHECK (status IN ('active', 'inactive', 'arch
ived')),
    CONSTRAINT workspace_products_name_not_empty CHECK (length(trim(name)) > 0),
    CONSTRAINT workspace_products_slug_valid CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);  

CREATE INDEX idx_workspace_products_workspace_id ON workspace_products(workspace_id);