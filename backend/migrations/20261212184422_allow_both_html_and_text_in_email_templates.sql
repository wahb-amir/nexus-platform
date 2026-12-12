BEGIN;

ALTER TABLE public.email_templates
  DROP CONSTRAINT email_templates_check;

ALTER TABLE public.email_templates
  ADD CONSTRAINT email_templates_check
  CHECK (
    NULLIF(btrim(html_content), '') IS NOT NULL
    OR NULLIF(btrim(text_content), '') IS NOT NULL
  );

COMMIT;
