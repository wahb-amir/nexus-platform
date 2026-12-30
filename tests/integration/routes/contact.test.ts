import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { getTestPool } from "../../helpers/database.js";
import { makeRequest } from "../../helpers/request.js";

const formSchema = {
  fields: [
    { name: "name", type: "string", required: true, minLength: 2 },
    { name: "email", type: "email", required: true },
  ],
};

let pool: Pool;
let suffix: string;
let workspaceId: string;
let productId: string;
let formId: string;
let formVersionId: string;

async function submit(payload: Record<string, unknown>) {
  return makeRequest("/api/contact/submit", "POST", payload);
}

beforeEach(async () => {
  const testPool = getTestPool();
  if (!testPool) {
    throw new Error("Test database is not initialized.");
  }
  pool = testPool;
  suffix = randomUUID().replaceAll("-", "");

  const workspace = await pool.query<{ id: string }>(
    `INSERT INTO workspaces (name, slug)
     VALUES ($1, $2)
     RETURNING id`,
    [`Contact Test ${suffix}`, `contact-test-${suffix}`],
  );
  workspaceId = workspace.rows[0]!.id;

  const product = await pool.query<{ id: string }>(
    `INSERT INTO workspace_products (workspace_id, name, slug, type)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [workspaceId, `Contact Product ${suffix}`, `contact-product-${suffix}`, "service"],
  );
  productId = product.rows[0]!.id;

  const form = await pool.query<{ id: string }>(
    `INSERT INTO contact_form (product_id, form_key)
     VALUES ($1, $2)
     RETURNING id`,
    [productId, `contact-${suffix}`],
  );
  formId = form.rows[0]!.id;

  const version = await pool.query<{ id: string }>(
    `INSERT INTO contact_form_version (form_id, version_number, title, schema)
     VALUES ($1, 1, 'Contact form', $2::jsonb)
     RETURNING id`,
    [formId, JSON.stringify(formSchema)],
  );
  formVersionId = version.rows[0]!.id;
  await pool.query(
    "UPDATE contact_form SET active_version_id = $1 WHERE id = $2",
    [formVersionId, formId],
  );
});

afterEach(async () => {
  await pool.query(
    "DELETE FROM contact_form_submission WHERE product_id = $1",
    [productId],
  );
  await pool.query("DELETE FROM workspaces WHERE id = $1", [workspaceId]);
});

describe("public contact submission route", () => {
  it("requires a non-empty form version ID and payload", async () => {
    const missingVersion = await submit({ payload: { name: "Ada" } });
    const missingPayload = await submit({ formVersionId });
    const blankVersion = await submit({
      formVersionId: "  ",
      payload: { name: "Ada" },
    });

    for (const response of [missingVersion, missingPayload, blankVersion]) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        ok: false,
        error: "formVersionId and payload are required",
      });
    }
  });

  it("returns not found for a missing or disabled form version", async () => {
    const missing = await submit({
      formVersionId: randomUUID(),
      payload: { name: "Ada", email: "ada@example.com" },
    });

    await pool.query("UPDATE contact_form SET enabled = false WHERE id = $1", [
      formId,
    ]);
    const disabled = await submit({
      formVersionId,
      payload: { name: "Ada", email: "ada@example.com" },
    });

    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      ok: false,
      error: "Form version not found or disabled",
    });
    expect(disabled.statusCode).toBe(404);
    expect(disabled.json()).toEqual({
      ok: false,
      error: "Form version not found or disabled",
    });
  });

  it("rejects a version that is no longer active", async () => {
    const inactive = await pool.query<{ id: string }>(
      `INSERT INTO contact_form_version (form_id, version_number, title, schema)
       VALUES ($1, 2, 'Inactive contact form', $2::jsonb)
       RETURNING id`,
      [formId, JSON.stringify(formSchema)],
    );

    const response = await submit({
      formVersionId: inactive.rows[0]!.id,
      payload: { name: "Ada", email: "ada@example.com" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      ok: false,
      error: "Form version is no longer active",
    });
  });

  it.each([
    [{ name: "Ada" }],
    [{ name: "Ada", email: "invalid-email" }],
    [{ name: "Ada", email: "ada@example.com", unexpected: "field" }],
    [null],
  ])("returns validation errors for an invalid submission payload", async (payload) => {
    const response = await submit({ formVersionId, payload });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      ok: false,
      errors: expect.any(Object),
    });
    expect(response.json()).not.toHaveProperty("submissionId");
  });

  it("trims and normalizes fields before persisting a valid submission", async () => {
    const response = await submit({
      formVersionId: ` ${formVersionId} `,
      payload: { name: "  Ada Lovelace  ", email: " ADA@EXAMPLE.COM " },
    });

    expect(response.statusCode).toBe(201);
    const { submissionId } = response.json() as { submissionId: string };
    expect(response.json()).toEqual({
      ok: true,
      submissionId: expect.any(String),
      message: "Form submitted successfully",
    });

    const stored = await pool.query<{
      product_id: string;
      form_version_id: string;
      contents: Record<string, unknown>;
    }>(
      `SELECT product_id, form_version_id, contents
       FROM contact_form_submission
       WHERE id = $1`,
      [submissionId],
    );
    expect(stored.rows).toEqual([
      {
        product_id: productId,
        form_version_id: formVersionId,
        contents: { name: "Ada Lovelace", email: "ada@example.com" },
      },
    ]);
  });

  it("sanitizes foreign-key failures from a stale cached form version", async () => {
    const valid = await submit({
      formVersionId,
      payload: { name: "Ada", email: "ada@example.com" },
    });
    expect(valid.statusCode).toBe(201);

    await pool.query("DELETE FROM workspace_products WHERE id = $1", [
      productId,
    ]);
    const stale = await submit({
      formVersionId,
      payload: { name: "Grace", email: "grace@example.com" },
    });

    expect(stale.statusCode).toBe(400);
    expect(stale.json()).toEqual({
      ok: false,
      error: "Invalid form submission",
    });
  });
});
