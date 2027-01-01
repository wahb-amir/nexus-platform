import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { hashToken, signJwt } from "@/utils/token.js";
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
let userIds: string[];
let extraWorkspaceIds: string[];

async function submit(payload: Record<string, unknown>) {
  return makeRequest("/api/contact/submit", "POST", payload);
}

async function createWorkspaceUser(
  role: "owner" | "admin" | "member",
): Promise<{ token: string }> {
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO users (username, email, password_hash, role, status)
     VALUES ($1, $2, 'unused-test-hash', 'user', 'verified')
     RETURNING id`,
    [`contact-${role}-${suffix}`, `contact-${role}-${suffix}@example.test`],
  );
  const userId = inserted.rows[0]!.id;
  userIds.push(userId);

  const sessionId = randomUUID();
  await pool.query(
    `INSERT INTO sessions (sid, user_id, refresh_token_hash)
     VALUES ($1, $2, $3)`,
    [sessionId, userId, hashToken(randomUUID())],
  );
  await pool.query(
    `INSERT INTO workspace_members
       (workspace_id, user_id, role, status, joined_at)
     VALUES ($1, $2, $3, 'active', NOW())`,
    [workspaceId, userId, role],
  );

  return { token: signJwt({ sub: userId, sid: sessionId }) };
}

function getForms(
  user?: { token: string },
  requestWorkspaceId: string | null = workspaceId,
) {
  return makeRequest("/api/contact/get-forms", "GET", undefined, {
    headers: {
      ...(user ? { authorization: `Bearer ${user.token}` } : {}),
      ...(requestWorkspaceId !== null
        ? { "workspace-id": requestWorkspaceId }
        : {}),
    },
  });
}

beforeEach(async () => {
  const testPool = getTestPool();
  if (!testPool) {
    throw new Error("Test database is not initialized.");
  }
  pool = testPool;
  suffix = randomUUID().replaceAll("-", "");
  userIds = [];
  extraWorkspaceIds = [];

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
  await pool.query("DELETE FROM workspaces WHERE id = ANY($1::uuid[])", [
    extraWorkspaceIds,
  ]);
  await pool.query("DELETE FROM workspaces WHERE id = $1", [workspaceId]);
  await pool.query("DELETE FROM sessions WHERE user_id = ANY($1::uuid[])", [
    userIds,
  ]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
});

describe("contact routes", () => {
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

  describe("private contact forms route", () => {
    it("requires authentication and a workspace ID", async () => {
      const unauthenticated = await getForms();
      const owner = await createWorkspaceUser("owner");
      const missingWorkspace = await getForms(owner, null);

      expect(unauthenticated.statusCode).toBe(401);
      expect(missingWorkspace.statusCode).toBe(400);
      expect(missingWorkspace.json()).toEqual({ error: "Missing workspaceId" });
    });

    it("denies users without an allowed workspace role", async () => {
      const member = await createWorkspaceUser("member");
      const response = await getForms(member);

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: "Forbidden" });
    });

    it("returns only workspace forms and preserves forms without an active version", async () => {
      const owner = await createWorkspaceUser("owner");
      const emptyVersionForm = await pool.query<{ id: string }>(
        `INSERT INTO contact_form (product_id, form_key)
         VALUES ($1, $2)
         RETURNING id`,
        [productId, `no-version-${suffix}`],
      );

      const otherWorkspace = await pool.query<{ id: string }>(
        `INSERT INTO workspaces (name, slug)
         VALUES ($1, $2)
         RETURNING id`,
        [`Other Contact Workspace ${suffix}`, `other-contact-${suffix}`],
      );
      const otherWorkspaceId = otherWorkspace.rows[0]!.id;
      extraWorkspaceIds.push(otherWorkspaceId);

      const otherProduct = await pool.query<{ id: string }>(
        `INSERT INTO workspace_products (workspace_id, name, slug, type)
         VALUES ($1, $2, $3, 'service')
         RETURNING id`,
        [
          otherWorkspaceId,
          `Other Contact Product ${suffix}`,
          `other-contact-product-${suffix}`,
        ],
      );
      const otherForm = await pool.query<{ id: string }>(
        `INSERT INTO contact_form (product_id, form_key)
         VALUES ($1, $2)
         RETURNING id`,
        [otherProduct.rows[0]!.id, `other-${suffix}`],
      );

      const response = await getForms(owner);
      const body = response.json() as {
        ok: boolean;
        forms: Array<{
          formId: string;
          productId: string;
          enabled: boolean;
          activeVersionId: string | null;
          formVersionId: string | null;
          schema: unknown;
        }>;
      };

      expect(response.statusCode).toBe(200);
      expect(body.ok).toBe(true);
      expect(body.forms).toHaveLength(2);
      expect(body.forms.map((form) => form.formId)).not.toContain(
        otherForm.rows[0]!.id,
      );
      expect(body.forms).toContainEqual(
        expect.objectContaining({
          formId: formId,
          productId,
          activeVersionId: formVersionId,
          formVersionId,
          schema: formSchema,
        }),
      );
      expect(body.forms).toContainEqual(
        expect.objectContaining({
          formId: emptyVersionForm.rows[0]!.id,
          productId,
          activeVersionId: null,
          formVersionId: null,
          schema: null,
        }),
      );
    });

    it("returns an empty list when the workspace has no forms", async () => {
      const owner = await createWorkspaceUser("owner");
      await pool.query("DELETE FROM contact_form WHERE product_id = $1", [
        productId,
      ]);

      const response = await getForms(owner);

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ok: true, forms: [] });
    });
  });
});
