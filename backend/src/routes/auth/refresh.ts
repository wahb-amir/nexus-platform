import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { pool } from "@/db.js";
import {
  generateOpaqueRefreshToken,
  hashToken,
  signJwt,
} from "@/utils/token.js";

const RefreshCookiesSchema = z.object({
  refresh_token: z.string().regex(/^[a-f\d]{64}$/i),
  session_id: z.uuidv4(),
});

function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie("refresh_token", { path: "/" });
  reply.clearCookie("access_token", { path: "/" });
  reply.clearCookie("session_id", { path: "/" });
}

interface RefreshSession {
  user_id: string;
  expires_at: Date;
  refresh_token_hash: string;
  revoked_at: Date | null;
  status: string;
  unexpired: boolean;
}

const refreshRouter: FastifyPluginAsync = async (fastify) => {
  fastify.post("/refresh", async (request, reply) => {
    reply.header("Cache-Control", "no-store");

    const cookies = RefreshCookiesSchema.safeParse(request.cookies);
    if (!cookies.success) {
      clearAuthCookies(reply);
      return reply.code(401).send({ error: "Invalid or expired session" });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const sessionResult = await client.query<RefreshSession>(
        `SELECT s.user_id,
                s.expires_at,
                s.refresh_token_hash,
                s.revoked_at,
                s.expires_at > NOW() AS unexpired,
                u.status
         FROM sessions AS s
         JOIN users AS u ON u.id = s.user_id
         WHERE s.sid = $1
         FOR UPDATE OF s`,
        [cookies.data.session_id],
      );
      const session = sessionResult.rows[0];
      if (
        !session ||
        session.revoked_at ||
        !session.unexpired ||
        session.status !== "verified"
      ) {
        await client.query("ROLLBACK");
        clearAuthCookies(reply);
        return reply.code(401).send({ error: "Invalid or expired session" });
      }

      const presentedTokenHash = hashToken(cookies.data.refresh_token);
      if (session.refresh_token_hash.trim() !== presentedTokenHash) {
        const replayResult = await client.query<{ recently_consumed: boolean }>(
          `SELECT consumed_at > statement_timestamp() - INTERVAL '10 seconds' AS recently_consumed
           FROM session_refresh_token_history
           WHERE sid = $1 AND refresh_token_hash = $2`,
          [cookies.data.session_id, presentedTokenHash],
        );

        const consumedToken = replayResult.rows[0];
        if (consumedToken?.recently_consumed) {
          await client.query("ROLLBACK");
          return reply.code(409).send({
            error: "Refresh recently completed; retry with the updated cookies",
          });
        }

        if (consumedToken) {
          await client.query(
            "UPDATE sessions SET revoked_at = NOW() WHERE sid = $1",
            [cookies.data.session_id],
          );
          await client.query("COMMIT");
          request.log.warn(
            { sid: cookies.data.session_id },
            "Refresh token replay detected; session revoked",
          );
        } else {
          await client.query("ROLLBACK");
        }

        clearAuthCookies(reply);
        return reply.code(401).send({ error: "Invalid or expired session" });
      }

      const refreshToken = generateOpaqueRefreshToken();
      const refreshTokenHash = hashToken(refreshToken);
      const accessToken = signJwt(
        { sub: session.user_id, sid: cookies.data.session_id },
        "5m",
      );

      await client.query(
        `INSERT INTO session_refresh_token_history (refresh_token_hash, sid, consumed_at)
         VALUES ($1, $2, clock_timestamp())`,
        [presentedTokenHash, cookies.data.session_id],
      );
      const updateResult = await client.query(
        `UPDATE sessions
         SET refresh_token_hash = $1, last_used_at = NOW()
         WHERE sid = $2
           AND refresh_token_hash = $3
           AND revoked_at IS NULL
           AND expires_at > clock_timestamp()`,
        [refreshTokenHash, cookies.data.session_id, presentedTokenHash],
      );
      if (updateResult.rowCount !== 1) {
        await client.query("ROLLBACK");
        clearAuthCookies(reply);
        return reply.code(401).send({ error: "Invalid or expired session" });
      }
      await client.query("COMMIT");

      const expiresAt = new Date(session.expires_at);
      reply.setCookie("refresh_token", refreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        expires: expiresAt,
      });
      reply.setCookie("access_token", accessToken, {
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        expires: new Date(Date.now() + 5 * 60 * 1000),
      });

      return reply.code(200).send({ message: "Session refreshed" });
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        request.log.error(
          { err: rollbackError },
          "Failed to roll back refresh transaction",
        );
      }
      throw error;
    } finally {
      client.release();
    }
  });
};

export default refreshRouter;
