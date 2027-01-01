import type { FastifyPluginAsync } from "fastify";
import { getValidator } from "@/lib/cache/singleflight-lru.js";
import { safeDatabaseErrorResponse } from "@/lib/errors/database.js";
import { pool } from "@/db.js";

class FormVersionUnavailableError extends Error {
  constructor(
    public readonly statusCode: 404 | 409 | 422,
    message: string,
  ) {
    super(message);
    this.name = "FormVersionUnavailableError";
  }
}

interface SubmitBody {
  formVersionId?: unknown;
  payload?: unknown;
}

const contactRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post("/contact/submit", async (request, reply) => {
    const body = (request.body ?? {}) as SubmitBody;
    const formVersionId =
      typeof body.formVersionId === "string" ? body.formVersionId.trim() : "";
    const payload = body.payload;

    if (!formVersionId || payload === undefined) {
      return reply.code(400).send({
        ok: false as const,
        error: "formVersionId and payload are required",
      });
    }

    try {
      let cachedForm;
      try {
        cachedForm = await getValidator(formVersionId);
      } catch (err) {
        return reply.code(404).send({
          ok: false as const,
          error: "Form version not found or disabled",
        });
      }

      if (!cachedForm.isActive) {
        return reply.code(409).send({
          ok: false as const,
          error: "Form version is no longer active",
        });
      }

      const validation = cachedForm.validator.validate(payload);
      if (!validation.ok) {
        return reply
          .code(400)
          .send({ ok: false as const, errors: validation.errors });
      }

      const normalizedPayload =
        "data" in validation ? validation.data : payload;

      const result = await pool.query<{ id: string }>(
        `INSERT INTO contact_form_submission (product_id, form_version_id, contents)
                 VALUES ($1, $2, $3::jsonb)
                 RETURNING id`,
        [
          cachedForm.productId,
          cachedForm.formVersionId,
          JSON.stringify(normalizedPayload),
        ],
      );

      return reply.code(201).send({
        ok: true,
        submissionId: result.rows[0]?.id,
        message: "Form submitted successfully",
      });
    } catch (error) {
      fastify.log.error(error);

      if (error instanceof FormVersionUnavailableError) {
        return reply
          .code(error.statusCode)
          .send({ ok: false as const, error: error.message });
      }

      const { statusCode, message } = safeDatabaseErrorResponse(error, {
        duplicate: "Duplicate form submission",
        invalid: "Invalid form submission",
      });
      return reply
        .code(statusCode)
        .send({ ok: false as const, error: message });
    }
  });
};

export default contactRoutes;
