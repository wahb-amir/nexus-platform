-- Add index for efficiently retrieving pending workspace invitations

CREATE INDEX idx_workspace_members_pending_invitations
ON workspace_members (user_id)
WHERE status = 'invited';