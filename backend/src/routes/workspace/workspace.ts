import { pool } from "@/db.js";
import type { FastifyPluginAsync } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { randomUUID } from "crypto";
function createWorkspaceSlug(workspaceName: string): string {
  return workspaceName
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
}

interface CreateWorkSpacePayload {
  workspaceName: string;
  description?: string;
}

interface InviteUserPayload {
  email: string;
  role: string;
}

const workspaceSchema = z.object({
  workspaceName: z.string().min(3).max(50),
  description: z.string().max(200).optional(),
});
const inviteUserSchema = z.object({
  email: z.email(),
  role: z.enum(["admin", "member", "owner"]),
});
const workspaceRouter: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: CreateWorkSpacePayload }>(
    "/workspace",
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

      try {
        const result = await pool.query(
          `WITH admin_check AS (
                SELECT 1
                FROM users
                WHERE id = $1 AND role = 'admin'
            )
            INSERT INTO workspaces (name, description, slug)
            SELECT $2, $3, $4
            FROM admin_check
            RETURNING id`,
          [userId, workspaceName, description || null, slug],
        );
        if (result.rows.length === 0) {
          return reply.code(403).send({ error: "Forbidden" });
        }
        const workspaceId = result.rows[0].id;
        return reply.code(201).send({ workspaceId });
      } catch (error) {
        request.log.error(error);
        return reply.code(500).send({ error: "Internal server error" });
      }
    },
  );
  fastify.post<{ Params: { workspaceId: string }; Body: InviteUserPayload }>(
    "/workspace/:workspaceId/invite",
    async (request, reply) => {
      const emailJobsRepository = createEmailJobsRepository(pool);
      const workspaceId = request.params.workspaceId;
      const userId = request.user?.id;
      if (!userId) {
        return reply.code(401).send({ error: "Unauthorized" });
      }
      const parsedBody = inviteUserSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
      }
      const { email, role } = parsedBody.data;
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
               AND user_status = 'verified'`,
          [email],
        );

        if (userRes.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(404).send({
            error: "Verified user not found",
          });
        }

        const targetUser = userRes.rows[0];

        // 3. Insert invite if not already a member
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
            error: "User is already a member or has a pending invitation",
          });
        }

        const execution_id=randomUUID()
        await emailJobsRepository.enqueueEmailJob(
          {
            type: "workspace_invitation",
            recipient: email,
            templateName: "workspace_invitation",
            payload: {
              user_name: targetUser.username,
              workspace_name: workspaceName,
              workspace_description: workspaceDescription,
              owner_name: inviterName ?? "Workspace Owner",
              inviter_id: userId,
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
};

export default workspaceRouter;
