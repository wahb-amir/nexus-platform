import type { FormSchemaDefinition } from "@/lib/validation/compile-schema.js";
import { pool } from "@/db.js";

export type LoadFormVersionResult =
  | { enabled: false; formId: string; productId: string }
  | {
      enabled: true;
      formId: string;
      productId: string;
      formVersionId: string;
      isActive: boolean;
      definition: FormSchemaDefinition;
    }
  | null;

export async function loadFormVersion(
  formVersionId: string,
): Promise<LoadFormVersionResult> {
  const result = await pool.query(
    `
    SELECT
      cfv.id AS form_version_id,
      cfv.schema,
      cf.id AS form_id,
      cf.product_id,
      cf.enabled,
      (cf.active_version_id = cfv.id) AS is_active
    FROM contact_form_version cfv
    JOIN contact_form cf
      ON cf.id = cfv.form_id
    WHERE cfv.id = $1;
    `,
    [formVersionId],
  );

  if (result.rowCount === 0) {
    return null;
  }

  const row = result.rows[0];

  if (!row.enabled) {
    return {
      enabled: false,
      formId: row.form_id,
      productId: row.product_id,
    };
  }

  return {
    enabled: true,
    formId: row.form_id,
    productId: row.product_id,
    formVersionId: row.form_version_id,
    isActive: row.is_active,
    definition: row.schema as FormSchemaDefinition,
  };
}
