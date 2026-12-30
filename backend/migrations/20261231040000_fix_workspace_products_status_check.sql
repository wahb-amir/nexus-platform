BEGIN;

ALTER TABLE workspace_products
DROP CONSTRAINT workspace_products_status_valid;

ALTER TABLE workspace_products
ADD CONSTRAINT workspace_products_status_valid
CHECK (status IN ('active', 'inactive', 'archived'));

COMMIT;
