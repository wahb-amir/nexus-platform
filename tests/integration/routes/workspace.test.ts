import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { hashToken, signJwt } from "@/utils/token.js";
import { getTestPool } from "../../helpers/database.js";
import { makeRequest } from "../../helpers/request.js";

type TestUser = {
  id: string;
  email: string;
  token: string;
};

let pool: Pool;
let suffix: string;
let workspaceSlugPrefix: string;
let workspaceId: string;
let userIds: string[];
let testEmails: string[];
let admin: TestUser;
let member: TestUser;
let invitee: TestUser;
let unverified: TestUser;

async function createUser(
  label: string,
  role: "admin" | "user" = "user",
  status: "verified" | "unverified" = "verified",
): Promise<TestUser> {
  const email = `${label}-${suffix}@workspace-test.example`;
  const username = `${label}_${suffix}`;
  const inserted = await pool.query<{ id: string }>(
    `INSERT INTO users (username, email, password_hash, role, status)
     VALUES ($1, $2, 'unused-test-hash', $3, $4)
     RETURNING id`,
    [username, email, role, status],
  );
  const id = inserted.rows[0]!.id;
  const sessionId = randomUUID();
  await pool.query(
    `INSERT INTO sessions (sid, user_id, refresh_token_hash)
     VALUES ($1, $2, $3)`,
    [sessionId, id, hashToken(randomUUID())],
  );
  userIds.push(id);
  testEmails.push(email);

  return {
    id,
    email,
    token: signJwt({ sub: id, sid: sessionId }),
  };
}

async function addMembership(
  userId: string,
  role: "owner" | "admin" | "member" = "member",
  status: "active" | "invited" | "rejected" = "active",
) {
  await pool.query(
    `INSERT INTO workspace_members
       (workspace_id, user_id, role, status, joined_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN NOW() ELSE NULL END)`,
    [workspaceId, userId, role, status, status === "active"],
  );
}

function request(
  endpoint: string,
  method: "GET" | "POST" | "PATCH",
  payload?: Record<string, string>,
  user?: TestUser,
  headers: Record<string, string> = {},
) {
  return makeRequest(endpoint, method, payload, {
    headers: {
      ...(user ? { authorization: `Bearer ${user.token}` } : {}),
      ...headers,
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
  workspaceSlugPrefix = `workspace-test-${suffix}`;
  userIds = [];
  testEmails = [];

  admin = await createUser("admin", "admin");
  member = await createUser("member");
  invitee = await createUser("invitee");
  unverified = await createUser("unverified", "user", "unverified");

  const workspace = await pool.query<{ id: string }>(
    `INSERT INTO workspaces (name, slug, description)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [`Workspace ${suffix}`, `${workspaceSlugPrefix}-main`, "Test workspace"],
  );
  workspaceId = workspace.rows[0]!.id;
  await addMembership(admin.id, "owner", "active");
  await addMembership(member.id, "member", "active");
});

afterEach(async () => {
  await pool.query(
    `DELETE FROM email_jobs
     WHERE recipient = ANY($1::text[])`,
    [testEmails],
  );
  await pool.query(
    `DELETE FROM workspaces
     WHERE id = $1 OR slug LIKE $2`,
    [workspaceId, `%${suffix}%`],
  );
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
});

describe("workspace route registration", () => {
  it.each([
    ["GET", "/api/workspace/pending-invitations"],
    ["POST", "/api/workspace/create-product"],
  ] as const)("requires authentication for %s %s", async (method, endpoint) => {
    const response = await request(endpoint, method);

    expect(response.statusCode).toBe(401);
  });

  it("requires a workspace ID for product routes", async () => {
    const response = await request(
      "/api/workspace/create-product",
      "POST",
      { name: "Test Product", type: "service" },
      admin,
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Missing workspaceId" });
  });

  it("enforces workspace membership before creating a product", async () => {
    const denied = await request(
      "/api/workspace/create-product",
      "POST",
      { name: "Denied Product", type: "service" },
      member,
      { "workspace-id": workspaceId },
    );
    expect(denied.statusCode).toBe(403);

    const missing = await request(
      "/api/workspace/create-product",
      "POST",
      { name: "Missing Workspace Product", type: "service" },
      admin,
      { "workspace-id": randomUUID() },
    );
    expect(missing.statusCode).toBe(404);
  });

  it.each([
    [{ name: "ab", type: "service" }],
    [{ name: "x".repeat(101), type: "service" }],
    [{ name: "Valid Product" }],
    [{ name: "Valid Product", type: "service", status: "pending" }],
    [{ name: "Valid Product", type: "service", unexpected: "value" }],
  ])("rejects invalid product payloads", async (payload) => {
    const response = await request(
      "/api/workspace/create-product",
      "POST",
      payload,
      admin,
      { "workspace-id": workspaceId },
    );

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe("Invalid request body");
  });

  it("rejects names that cannot produce a product slug", async () => {
    const response = await request(
      "/api/workspace/create-product",
      "POST",
      { name: "!!!", type: "service" },
      admin,
      { "workspace-id": workspaceId },
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: "Product name cannot generate a valid slug",
    });
  });

  it("creates a product with a normalized slug and trimmed fields", async () => {
    const name = `Crème Brûlée ${suffix}`;
    const response = await request(
      "/api/workspace/create-product",
      "POST",
      {
        name: ` ${name} `,
        type: "service",
        description: "  Product details  ",
        status: "archived",
      },
      admin,
      { "workspace-id": workspaceId },
    );

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      success: true,
      message: "Product created successfully",
      product: {
        workspace_id: workspaceId,
        name,
        type: "service",
        description: "Product details",
        status: "archived",
        slug: `creme-brulee-${suffix}`,
        id: expect.any(String),
      },
    });
    const stored = await pool.query<{ slug: string }>(
      `SELECT slug FROM workspace_products
       WHERE workspace_id = $1 AND name = $2`,
      [workspaceId, name],
    );
    expect(stored.rows).toEqual([{ slug: `creme-brulee-${suffix}` }]);
  });

  it("defaults the product status to active and description to null", async () => {
    const response = await request(
      "/api/workspace/create-product",
      "POST",
      { name: `Basic Product ${suffix}`, type: "service" },
      admin,
      { "workspace-id": workspaceId },
    );

    expect(response.statusCode).toBe(201);
    expect(response.json().product).toMatchObject({
      description: null,
      status: "active",
    });
  });

  it("returns a conflict when the product slug already exists", async () => {
    const payload = {
      name: `Duplicate Product ${suffix}`,
      type: "service",
    };
    const first = await request(
      "/api/workspace/create-product",
      "POST",
      payload,
      admin,
      { "workspace-id": workspaceId },
    );
    const duplicate = await request(
      "/api/workspace/create-product",
      "POST",
      payload,
      admin,
      { "workspace-id": workspaceId },
    );

    expect(first.statusCode).toBe(201);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      error: "A product with this slug already exists",
    });
  });
});

describe("workspace creation", () => {
  it.each([
    [{ workspaceName: "ab" }],
    [{ workspaceName: "x".repeat(51) }],
    [{ workspaceName: "Valid name", description: "x".repeat(201) }],
  ])("rejects invalid workspace payloads", async (payload) => {
    const response = await request(
      "/api/workspace/create",
      "POST",
      payload,
      admin,
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid request body" });
  });

  it("rejects names that cannot produce a slug", async () => {
    const response = await request(
      "/api/workspace/create",
      "POST",
      { workspaceName: "!!!" },
      admin,
    );

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid workspace name" });
  });

  it("allows only administrators to create a workspace", async () => {
    const response = await request(
      "/api/workspace/create",
      "POST",
      { workspaceName: `Member ${suffix}` },
      member,
    );

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: "Forbidden" });
  });

  it("creates an active owner and stores a normalized slug", async () => {
    const workspaceName = `  New Workspace ${suffix}! `;
    const response = await request(
      "/api/workspace/create",
      "POST",
      { workspaceName, description: "" },
      admin,
    );

    expect(response.statusCode).toBe(201);
    const { workspaceId: createdId } = response.json() as {
      workspaceId: string;
    };
    const result = await pool.query<{
      name: string;
      description: string | null;
      slug: string;
      role: string;
      status: string;
      joined_at: Date | null;
    }>(
      `SELECT w.name, w.description, w.slug, wm.role, wm.status, wm.joined_at
       FROM workspaces w
       JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE w.id = $1 AND wm.user_id = $2`,
      [createdId, admin.id],
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      name: workspaceName,
      description: "",
      slug: `new-workspace-${suffix}`,
      role: "owner",
      status: "active",
      joined_at: expect.any(Date),
    });
  });

  it("rolls back a duplicate-slug creation instead of leaving partial data", async () => {
    const workspaceName = `Duplicate ${suffix}`;
    const first = await request(
      "/api/workspace/create",
      "POST",
      { workspaceName },
      admin,
    );
    const second = await request(
      "/api/workspace/create",
      "POST",
      { workspaceName },
      admin,
    );

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(500);
    const rows = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM workspaces
       WHERE slug = $1`,
      [`duplicate-${suffix}`],
    );
    expect(rows.rows[0]!.count).toBe(1);
  });
});

describe("workspace invitations", () => {
  it.each([
    [{ email: "not-an-email", role: "member", workspaceId: "id" }],
    [{ email: "target@example.test", role: "viewer", workspaceId: "id" }],
    [{ email: "target@example.test", role: "member", workspaceId: "not-a-uuid" }],
  ])("rejects invalid invite payloads", async (payload) => {
    const response = await request(
      "/api/workspace/invite",
      "POST",
      payload,
      admin,
    );

    expect(response.statusCode).toBe(400);
  });

  it("requires authentication and workspace owner or admin membership", async () => {
    const payload = {
      email: invitee.email,
      role: "member",
      workspaceId,
    };
    const unauthenticated = await request(
      "/api/workspace/invite",
      "POST",
      payload,
    );
    const memberResponse = await request(
      "/api/workspace/invite",
      "POST",
      payload,
      member,
    );

    expect(unauthenticated.statusCode).toBe(401);
    expect(memberResponse.statusCode).toBe(403);
    expect(memberResponse.json()).toEqual({
      error: "Insufficient permissions",
    });
  });

  it("does not invite an unverified user", async () => {
    const response = await request(
      "/api/workspace/invite",
      "POST",
      {
        email: unverified.email,
        role: "member",
        workspaceId,
      },
      admin,
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "Verified user not found" });
  });

  it.each([
    ["invited", "User already has a pending invitation"],
    ["active", "User is already in the workspace"],
    ["rejected", "User is already in the workspace"],
  ] as const)(
    "rejects a target who already has a %s membership",
    async (status, error) => {
      await addMembership(
        invitee.id,
        "member",
        status,
      );
      const response = await request(
        "/api/workspace/invite",
        "POST",
        {
          email: invitee.email,
          role: "member",
          workspaceId,
        },
        admin,
      );

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ error });
    },
  );

  it("creates an invitation and enqueues its email in the same transaction", async () => {
    const response = await request(
      "/api/workspace/invite",
      "POST",
      {
        email: invitee.email,
        role: "admin",
        workspaceId,
      },
      admin,
    );

    expect(response.statusCode).toBe(201);
    const membership = await pool.query<{ role: string; status: string }>(
      `SELECT role, status
       FROM workspace_members
       WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, invitee.id],
    );
    expect(membership.rows).toEqual([{ role: "admin", status: "invited" }]);

    const jobs = await pool.query<{
      type: string;
      recipient: string;
      payload: Record<string, unknown>;
      idempotency_key: string;
    }>(
      `SELECT type, recipient, payload, idempotency_key
       FROM email_jobs
       WHERE recipient = $1 AND type = 'workspace_invitation'`,
      [invitee.email],
    );
    expect(jobs.rows).toHaveLength(1);
    expect(jobs.rows[0]).toMatchObject({
      type: "workspace_invitation",
      recipient: invitee.email,
      payload: {
        invite_url: "http://localhost:3000/workspace/invite",
        role: "admin",
        workspace_name: `Workspace ${suffix}`,
        workspace_description: "Test workspace",
        owner_name: `admin_${suffix}`,
      },
      idempotency_key: expect.stringMatching(
        new RegExp(`^workspace_invitation-.+\\:${workspaceId}:${invitee.email}$`),
      ),
    });
  });

  it("handles two concurrent invitations without creating duplicate memberships", async () => {
    const payload = {
      email: invitee.email,
      role: "member",
      workspaceId,
    };
    const [first, second] = await Promise.all([
      request("/api/workspace/invite", "POST", payload, admin),
      request("/api/workspace/invite", "POST", payload, admin),
    ]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([201, 409]);
    const memberships = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM workspace_members
       WHERE workspace_id = $1 AND user_id = $2`,
      [workspaceId, invitee.id],
    );
    expect(memberships.rows[0]!.count).toBe(1);
  });

  it("returns pending invitations only for the authenticated user", async () => {
    const secondWorkspace = await pool.query<{ id: string }>(
      `INSERT INTO workspaces (name, slug)
       VALUES ($1, $2)
       RETURNING id`,
      [`Second ${suffix}`, `${workspaceSlugPrefix}-second`],
    );
    const secondWorkspaceId = secondWorkspace.rows[0]!.id;
    await addMembership(invitee.id, "member", "invited");
    await pool.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role, status)
       VALUES ($1, $2, 'admin', 'invited')`,
      [secondWorkspaceId, invitee.id],
    );

    const response = await request(
      "/api/workspace/pending-invitations",
      "GET",
      undefined,
      invitee,
    );

    expect(response.statusCode).toBe(200);
    expect(response.json().pendingInvitations).toEqual(
      expect.arrayContaining([
        {
          workspace_id: workspaceId,
          workspace_name: `Workspace ${suffix}`,
          invited_role: "member",
        },
        {
          workspace_id: secondWorkspaceId,
          workspace_name: `Second ${suffix}`,
          invited_role: "admin",
        },
      ]),
    );
  });

  it("returns an empty pending list when the user has no invitations", async () => {
    const response = await request(
      "/api/workspace/pending-invitations",
      "GET",
      undefined,
      invitee,
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ pendingInvitations: [] });
  });
});

describe("invitation responses", () => {
  it.each([
    [{ action: "cancel", workspaceId }],
    [{ action: "accept", workspaceId: "not-a-uuid" }],
  ])("rejects invalid response payloads", async (payload) => {
    const response = await request(
      "/api/workspace/invitations",
      "PATCH",
      payload,
      invitee,
    );

    expect(response.statusCode).toBe(400);
  });

  it("requires authentication", async () => {
    const response = await request(
      "/api/workspace/invitations",
      "PATCH",
      { action: "accept", workspaceId },
    );

    expect(response.statusCode).toBe(401);
  });

  it("returns 404 if the current user has no membership", async () => {
    const response = await request(
      "/api/workspace/invitations",
      "PATCH",
      { action: "accept", workspaceId },
      invitee,
    );

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "Invitation not found" });
  });

  it.each([
    ["accept", "active"],
    ["reject", "rejected"],
  ] as const)(
    "responds to an invitation with action %s",
    async (action, expectedStatus) => {
      await addMembership(invitee.id, "member", "invited");
      const response = await request(
        "/api/workspace/invitations",
        "PATCH",
        { action, workspaceId },
        invitee,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        message:
          action === "accept" ? "Invitation accepted" : "Invitation rejected",
        workspaceId,
      });
      const membership = await pool.query<{
        status: string;
        joined_at: Date | null;
      }>(
        `SELECT status, joined_at
         FROM workspace_members
         WHERE workspace_id = $1 AND user_id = $2`,
        [workspaceId, invitee.id],
      );
      expect(membership.rows[0]?.status).toBe(expectedStatus);
      if (action === "accept") {
        expect(membership.rows[0]?.joined_at).toBeInstanceOf(Date);
      } else {
        expect(membership.rows[0]?.joined_at).toBeNull();
      }
    },
  );

  it.each([
    ["accept", "active", "Invitation already accepted"],
    ["reject", "rejected", "Invitation already rejected"],
  ] as const)(
    "is idempotent when the invitation is already %s",
    async (action, status, message) => {
      await addMembership(invitee.id, "member", status);
      const response = await request(
        "/api/workspace/invitations",
        "PATCH",
        { action, workspaceId },
        invitee,
      );

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ message, workspaceId });
    },
  );

  it.each([
    ["reject", "active"],
    ["accept", "rejected"],
  ] as const)(
    "conflicts when action %s contradicts status %s",
    async (action, status) => {
      await addMembership(invitee.id, "member", status);
      const response = await request(
        "/api/workspace/invitations",
        "PATCH",
        { action, workspaceId },
        invitee,
      );

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: "Invitation has already been processed",
      });
    },
  );
});
