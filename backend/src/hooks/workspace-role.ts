import type { FastifyReply, FastifyRequest } from 'fastify';
import {pool} from "@/db.js";
// NOTE : This hook should be executed after the auth hook, so that request.user is available
export type WorkspaceRole = 'owner' | 'admin' | 'member';

export interface WorkspaceAccess {
  exists: boolean;
  role: WorkspaceRole | null;
  workspaceId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    workspaceAccess?: WorkspaceAccess;
  }
}
export function requireWorkspaceRole(allowedRoles: WorkspaceRole[]) {
    return async function workspaceRoleHook(
      request: FastifyRequest<{ Params: { workspaceId?: string } }>,
      reply: FastifyReply,
    ) {
      const workspaceId = request.headers['workspace-id'] as string | undefined;
      const userId = request.user?.id;

      if (!workspaceId) {
        return reply.code(400).send({ error: 'Missing workspaceId' });
      }
      if (!userId) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }

      const { rows } = await pool.query<{ exists: boolean; role: WorkspaceRole | null }>(
        `SELECT
           TRUE AS exists,
           wm.role
         FROM workspaces w
         LEFT JOIN workspace_members wm
           ON wm.workspace_id = w.id
          AND wm.user_id = $2
         WHERE w.id = $1
         LIMIT 1`,
        [workspaceId, userId],
      );

      if (rows.length === 0) {
        return reply.code(404).send({ error: 'Workspace not found' });
      }

      const role = rows[0].role;
      if (!role || !allowedRoles.includes(role)) {
        return reply.code(403).send({ error: 'Forbidden' });
      }

      request.workspaceAccess = { exists: true, role,workspaceId };
    };
}