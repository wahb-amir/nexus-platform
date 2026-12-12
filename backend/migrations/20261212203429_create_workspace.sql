
CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    
    name VARCHAR(65) NOT NULL,

    slug VARCHAR(100) NOT NULL UNIQUE,

    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT workspaces_name_not_empty
        CHECK (length(trim(name)) > 0),

    CONSTRAINT workspaces_slug_valid
        CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);


CREATE TABLE workspace_members (
    workspace_id UUID NOT NULL
        REFERENCES workspaces(id) ON DELETE CASCADE,

    user_id UUID NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    role VARCHAR(20) NOT NULL DEFAULT 'member',
    status varchar(20) NOT NULL DEFAULT 'invited',
    joined_at TIMESTAMPTZ,

    PRIMARY KEY (workspace_id, user_id),

    CONSTRAINT workspace_members_status_valid
        CHECK (status IN ('active', 'invited')),
    CONSTRAINT workspace_members_joined_at_valid
        CHECK (status <> 'invited' OR joined_at IS NULL),
    CONSTRAINT workspace_members_valid_role
        CHECK (role IN ('owner', 'admin', 'member'))
);


CREATE INDEX idx_workspace_members_user_id
    ON workspace_members(user_id);
