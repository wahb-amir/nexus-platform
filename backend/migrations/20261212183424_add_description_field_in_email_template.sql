-- Add migration script here
ALTER TABLE email_templates
    ADD COLUMN description TEXT;
