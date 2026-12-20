BEGIN;

-- 1. Remove the existing constraint
ALTER TABLE workspace_members 
DROP CONSTRAINT workspace_members_status_valid;

-- 2. Add the updated constraint
ALTER TABLE workspace_members 
ADD CONSTRAINT workspace_members_status_valid CHECK (status IN ('active', 'invited','rejected'));

COMMIT;