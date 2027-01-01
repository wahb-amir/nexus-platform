import type { FastifyPluginAsync } from "fastify";
import { safeDatabaseErrorResponse } from "@/lib/errors/database.js";
import { pool } from "@/db.js";

const privateContactRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get("/contact/get-forms", async (request, reply) => {
    const workspaceId = request.workspaceAccess?.workspaceId;
    if (!workspaceId) {
      return reply.code(401).send({ ok: false, error: "Unauthorized" });
    }

    try {
      const { rows } = await pool.query<{
        form_id: string;
        product_id: string;
        enabled: boolean;
        active_version_id: string | null;
        form_version_id: string | null;
        schema: unknown;
      }>(
        `SELECT
           cf.id AS form_id,
           cf.product_id,
           cf.enabled,
           cf.active_version_id,
           cfv.id AS form_version_id,
           cfv.schema
         FROM contact_form AS cf
         JOIN workspace_products AS wp ON wp.id = cf.product_id
         LEFT JOIN contact_form_version AS cfv
           ON cfv.id = cf.active_version_id
          AND cfv.form_id = cf.id
         WHERE wp.workspace_id = $1`,
        [workspaceId],
      );

      const forms = rows.map((row) => ({
        formId: row.form_id,
        productId: row.product_id,
        enabled: row.enabled,
        activeVersionId: row.active_version_id,
        formVersionId: row.form_version_id,
        schema: row.schema,
      }));

      return reply.code(200).send({ ok: true, forms });
    } catch (error) {
      request.log.error({ err: error }, "Failed to fetch contact forms");
      const { statusCode, message } = safeDatabaseErrorResponse(error);
      return reply.code(statusCode).send({ ok: false, error: message });
    }
  });
};

export default privateContactRoutes;