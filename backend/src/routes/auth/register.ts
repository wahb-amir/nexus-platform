import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { pool } from "@/db.js";
import { hashPassword } from "@/utils/password.js";
import { generateOTP, hashToken } from "@/utils/token.js";
import { randomUUID } from "node:crypto";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { env } from "@/config/env.js";
const RegisterRequestBodySchema = z.object({
  username: z.string().trim().min(3).max(32),
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(8).max(32),
});

interface RegisterRequestBody {
  username: string;
  email: string;
  password: string;
}

const registerRouter: FastifyPluginAsync = async (fastify) => {
  const emailJobsRepository = createEmailJobsRepository(pool);
  fastify.post<{ Body: RegisterRequestBody }>(
    "/register",
    async (request, reply) => {
      const parsedBody = RegisterRequestBodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
      }

      const { username, email, password } = parsedBody.data;
      const passwordHash = await hashPassword(password);

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const userResult = await client.query<{ id: string }>(
          "INSERT INTO users (username, email, password_hash) VALUES ($1, $2, $3) RETURNING id",
          [username, email.toLowerCase(), passwordHash],
        );
        const otp = generateOTP();
        const hashedOtp = hashToken(otp);
        const challengeId = randomUUID();
        const expiresMinutes = 10;
        const expiresAt = new Date(Date.now() + expiresMinutes * 60 * 1000);

        await client.query(
          "INSERT INTO email_verification_otps (user_id, otp_hash, challenge_id, expires_at) VALUES ($1, $2, $3, $4)",
          [userResult.rows[0].id, hashedOtp, challengeId, expiresAt],
        );

        await emailJobsRepository.enqueueEmailJob(
          {
            type: "account_activation",
            recipient: email,
            templateName: "account_activation",
            payload: {
              user_name: username,
              otp,
              challenge_id: challengeId,
              verification_url: `${env.APP_URL}/activate?challengeId=${challengeId}`,
              expires_in: `${expiresMinutes} minutes`,
              year: new Date().getFullYear(),
            },
            idempotencyKey: `account_activation:${challengeId}`,
          },
          client,
        );

        await client.query("COMMIT");
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          request.log.error(
            { err: rollbackError },
            "Failed to roll back registration transaction",
          );
        }
        const databaseError = error as { code?: string; constraint?: string };
        if (
          databaseError.code === "23505"
        ) {
          return reply
            .code(409)
            .send({ error: "An account with this email already exists" });
        }
        request.log.error({ err: error }, "Failed to register account");
        return reply.code(500).send({ error: "Unable to complete registration" });
      } finally {
        client.release();
      }

      return reply.code(201).send({ message: "Registration successful" });
    },
  );
};

export default registerRouter;
