import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { verifyJwt } from "@/utils/token.js";
import { pool } from "@/db.js";

export interface AuthUser {
  id: string;
  status: string;
  sid: string;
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

  const payload = verifyJwt<{ sub: string; sid: string }>(token);
  const parsedPayload = z
    .object({ sub: z.uuidv4(), sid: z.uuidv4() })
    .safeParse(payload);
  if (!parsedPayload.success) {
    return reply.code(401).send({ error: "Invalid or expired token" });
  }

  const result = await pool.query<{ id: string; status: string }>(
    `SELECT u.id, u.status
     FROM users AS u
     JOIN sessions AS s ON s.user_id = u.id
     WHERE u.id = $1
       AND s.sid = $2
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()`,
    [parsedPayload.data.sub, parsedPayload.data.sid],
  );

  if (result.rowCount === 0) {
    return reply.code(401).send({ error: "Invalid or expired session" });
  }

  const user = result.rows[0];
  if (user.status !== "verified") {
    return reply.code(403).send({ error: "User is not verified" });
  }

  request.user = {
    id: user.id,
    status: user.status,
    sid: parsedPayload.data.sid,
  };
}
