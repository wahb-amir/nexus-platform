import { pool } from "@/db.js";
import type { FastifyPluginAsync } from "fastify";
import type { PoolClient } from "pg";
import { uuid, z } from "zod";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { randomUUID, UUID } from "crypto";
import { env } from "@/config/env.js";

function createWorkspaceSlug(workspaceName: string): string {
  return workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

interface CreateWorkSpacePayload {
  workspaceName: string;
  description?: string;
}

interface InviteUserPayload {
  email: string;
  role: string;
  workspaceId: UUID;
}

const workspaceSchema = z.object({
  workspaceName: z.string().min(3).max(50),
  description: z.string().max(200).optional(),
});
const inviteUserSchema = z.object({
  email: z.email(),
  role: z.enum(["admin", "member", "owner"]),
  workspaceId: uuid(),
});

const workspaceRouter: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: CreateWorkSpacePayload }>(
    "/workspace/create",
    async (request, reply) => {
      const parsedBody = workspaceSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
      }
      const { workspaceName, description } = parsedBody.data;
      const userId = request.user?.id;
      if (!userId) {
        return reply.code(401).send({ error: "Unauthorized" });
      }
      const slug = createWorkspaceSlug(workspaceName);
      if (!slug) {
        return reply.code(400).send({ error: "Invalid workspace name" });
      }
      let client: PoolClient | null = null;
      try {
        client = await pool.connect();
        await client.query("BEGIN");
        const result = await client.query(
          `WITH admin_check AS (
                SELECT 1
                FROM users
                WHERE id = $1 AND role = 'admin'
            )
            INSERT INTO workspaces (name, description, slug)
            SELECT $2, $3, $4
            FROM admin_check
            RETURNING id`,
          [userId, workspaceName, description ?? null, slug],
        );
        if (result.rows.length === 0) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "Forbidden" });
        }

        const workspaceId = result.rows[0].id;
        await client.query(
          `INSERT INTO workspace_members
             (workspace_id, user_id, role, status, joined_at)
           VALUES ($1, $2, 'owner', 'active', NOW())`,
          [workspaceId, userId],
        );
        await client.query("COMMIT");
        return reply.code(201).send({ workspaceId });
      } catch (error) {
        if (client) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            request.log.error(rollbackError, "Transaction rollback failed");
          }
        }
        request.log.error(error);
        return reply.code(500).send({ error: "Internal server error" });
      } finally {
        client?.release();
      }
    },
  );
  fastify.post<{ Body: InviteUserPayload }>(
    "/workspace/invite",
    async (request, reply) => {
      const emailJobsRepository = createEmailJobsRepository(pool);
      const userId = request.user?.id;
      if (!userId) {
        return reply.code(401).send({ error: "Unauthorized" });
      }
      const parsedBody = inviteUserSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
      }
      const { email, role, workspaceId } = parsedBody.data;
      let client: PoolClient | null = null;
      try {
        client = await pool.connect();
        await client.query("BEGIN");

        const authRes = await client.query(
          `SELECT w.name AS workspace_name,
                    w.description AS workspace_description,
                    inviter.username AS inviter_name
             FROM workspace_members wm
             INNER JOIN workspaces w
                 ON w.id = wm.workspace_id
             INNER JOIN users inviter
                 ON inviter.id = wm.user_id
             WHERE wm.workspace_id = $1
               AND wm.user_id = $2
               AND wm.role IN ('owner', 'admin')
             FOR SHARE OF wm`,
          [workspaceId, userId],
        );
        if (authRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(403).send({
            error: "Insufficient permissions",
          });
        }
        const {
          workspace_name: workspaceName,
          workspace_description: workspaceDescription,
          inviter_name: inviterName,
        } = authRes.rows[0];

        // 2. Find verified target user
        const userRes = await client.query(
          `SELECT id, username
             FROM users
             WHERE LOWER(email) = LOWER($1)
               AND status = 'verified'`,
          [email],
        );

        if (userRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(404).send({
            error: "Verified user not found",
          });
        }

        const targetUser = userRes.rows[0];

        // 3. Check existing membership before inserting the invitation
        const existingMembership = await client.query(
          `SELECT status
             FROM workspace_members
             WHERE workspace_id = $1 AND user_id = $2`,
          [workspaceId, targetUser.id],
        );

        if (existingMembership.rows.length > 0) {
          await client.query("ROLLBACK");
          const existingStatus = existingMembership.rows[0].status;
          if (existingStatus === "invited") {
            return reply.code(409).send({
              error: "User already has a pending invitation",
            });
          }
          return reply.code(409).send({
            error: "User is already in the workspace",
          });
        }

        // 4. Insert invite
        const inviteRes = await client.query(
          `INSERT INTO workspace_members (workspace_id, user_id, role, status)
             VALUES ($1, $2, $3, 'invited')
             ON CONFLICT (workspace_id, user_id) DO NOTHING
             RETURNING user_id`,
          [workspaceId, targetUser.id, role],
        );

        if (inviteRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(409).send({
            error: "User already has a pending invitation",
          });
        }

        const execution_id = randomUUID();
        await emailJobsRepository.enqueueEmailJob(
          {
            type: "workspace_invitation",
            recipient: email,
            templateName: "workspace_invitation",
            payload: {
              invite_url: `${env.APP_URL}/workspace/invite`,
              user_name: targetUser.username,
              role,
              workspace_name: workspaceName,
              workspace_description: workspaceDescription,
              owner_name: inviterName ?? "Workspace Owner",
              year: new Date().getFullYear(),
            },
            idempotencyKey: `workspace_invitation-${execution_id}:${workspaceId}:${email.toLowerCase()}`,
          },
          client,
        );

        await client.query("COMMIT");
        return reply
          .code(201)
          .send({ message: `User invited to workspace ${workspaceId}` });
      } catch (error) {
        if (client) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            request.log.error(rollbackError, "Transaction rollback failed");
          }
        }

        request.log.error(error, "Workspace invitation failed");

        return reply.code(500).send({
          error: "Internal server error",
        });
      } finally {
        client?.release();
      }
    },
  );

  fastify.get("/workspace/pending-invitations", async (request, reply) => {
    const userId = request.user?.id;

    if (!userId) {
      return reply.code(401).send({
        error: "Unauthorized",
      });
    }

    try {
      const result = await pool.query(
        `SELECT
         w.id AS workspace_id,
         w.name AS workspace_name,
         wm.role AS invited_role
       FROM workspace_members wm
       INNER JOIN workspaces w
         ON w.id = wm.workspace_id
       WHERE wm.user_id = $1
         AND wm.status = 'invited'`,
        [userId],
      );

      return reply.code(200).send({
        pendingInvitations: result.rows,
      });
    } catch (error) {
      request.log.error(
        { err: error, userId },
        "Failed to fetch pending invitations",
      );
      return reply.code(500).send({
        error: "Internal server error",
      });
    }
  });

  fastify.patch<{
    Body: { action: "accept" | "reject"; workspaceId: string };
  }>("/workspace/invitations", async (request, reply) => {
    const userId = request.user?.id;

    if (!userId) {
      return reply.code(401).send({
        error: "Unauthorized",
      });
    }

    const parsedBody = z
      .object({
        action: z.enum(["accept", "reject"]),
        workspaceId: uuid(),
      })
      .safeParse(request.body);

    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "Invalid request body",
      });
    }

    const { action, workspaceId } = parsedBody.data;

    let client: PoolClient | null = null;

    try {
      client = await pool.connect();
      await client.query("BEGIN");

      const result = await client.query(
        `SELECT status
     FROM workspace_members
     WHERE workspace_id = $1
       AND user_id = $2
     FOR UPDATE`,
        [workspaceId, userId],
      );

      if (result.rowCount === 0) {
        await client.query("ROLLBACK");

        return reply.code(404).send({
          error: "Invitation not found",
        });
      }

      const currentStatus = result.rows[0].status;

      if (currentStatus !== "invited") {
        await client.query("ROLLBACK");

        if (
          (action === "accept" && currentStatus === "active") ||
          (action === "reject" && currentStatus === "rejected")
        ) {
          return reply.code(200).send({
            message: `Invitation already ${action === "accept" ? "accepted" : "rejected"}`,
            workspaceId,
          });
        }

        return reply.code(409).send({
          error: "Invitation has already been processed",
        });
      }

      const updated = await client.query(
        `UPDATE workspace_members
     SET status = $3::varchar,
         joined_at = CASE
           WHEN $3::varchar = 'active' THEN NOW()
           ELSE joined_at
         END
     WHERE workspace_id = $1
       AND user_id = $2
     RETURNING workspace_id`,
        [workspaceId, userId, action === "accept" ? "active" : "rejected"],
      );

      await client.query("COMMIT");

      return reply.code(200).send({
        message:
          action === "accept" ? "Invitation accepted" : "Invitation rejected",
        workspaceId: updated.rows[0].workspace_id,
      });
    } catch (error) {
      await client?.query("ROLLBACK").catch(() => {});

      request.log.error(
        { err: error, userId, workspaceId },
        "Failed to respond to workspace invitation",
      );

      return reply.code(500).send({
        error: "Internal server error",
      });
    } finally {
      client?.release();
    }
  });
};

export default workspaceRouter;
