import type { FastifyReply, FastifyRequest } from "fastify";
import { verifyJwt } from "@/utils/token.js";
import { pool } from "@/db.js";

export interface AuthUser {
  id: string;
  status: string;
  sid?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export async function authHook(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const authorization = request.headers.authorization;
  const token = authorization?.split(" ")[1];

  if (!token) {
    reply.code(401).send({ error: "Missing bearer token" });
    return;
  }

  try {
    const payload = verifyJwt<{ sub: string; sid?: string }>(token);
    if (!payload || !payload.sub) {
      return reply.code(401).send({ error: "Invalid or expired token" });
    }

    const result = await pool.query<{ id: string; status: string }>(
      "SELECT id, status FROM users WHERE id = $1",
      [payload.sub],
    );

    if (result.rowCount === 0) {
      return reply.code(401).send({ error: "User not found" });
    }

    const user = result.rows[0];
    if (user.status !== "verified") {
      return reply.code(403).send({ error: "User is not verified" });
    }

    request.user = {
      id: user.id,
      status: user.status,
      sid: payload.sid,
    };
  } catch {
    reply.code(401).send({ error: "Invalid or expired token" });
  }
}
