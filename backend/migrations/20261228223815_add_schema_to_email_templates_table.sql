ALTER TABLE email_templates
ADD COLUMN schema JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE email_templates
ALTER COLUMN schema DROP DEFAULT;
