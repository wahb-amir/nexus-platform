import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { pool } from "@/db.js";
import { hashPassword } from "@/utils/password.js";
import { generateOTP, hashToken } from "@/utils/token.js";
import { randomUUID } from "node:crypto";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { env } from "@/config/env.js";
import { PoolClient } from "pg";
import { EncryptedOtp, encryptOtp } from "@/utils/encryption.js";

const RegisterRequestBodySchema = z.object({
  username: z.string().trim().min(3).max(32),
  email: z.email(),
  password: z.string().min(8).max(32),
});

type InsertUserRow = {
  id: string;
  status: string;
  inserted: boolean;
};

type RegisterRequestBody = z.infer<typeof RegisterRequestBodySchema>;

const registerRouter: FastifyPluginAsync = async (fastify) => {
  const emailJobsRepository = createEmailJobsRepository(pool);
  fastify.post<{ Body: RegisterRequestBody }>(
    "/register",
    async (request, reply) => {
      const parsedBody = RegisterRequestBodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
      }

      let client: PoolClient | null = null;
      try {
        const { username, email, password } = parsedBody.data;
        const passwordHash = await hashPassword(password);

        client = await pool.connect();
        await client.query("BEGIN");

        const userResult = await client.query<InsertUserRow>(
          `WITH inserted_user AS (
          INSERT INTO users (username, email, password_hash)
          VALUES ($1, $2, $3)
          ON CONFLICT (email) DO NOTHING
          RETURNING id, status
        )
        SELECT id, status, TRUE AS inserted
        FROM inserted_user
        UNION ALL
        SELECT id, status, FALSE AS inserted
        FROM users
        WHERE email = $2
          AND NOT EXISTS (SELECT 1 FROM inserted_user)`,
          [username, email.toLowerCase(), passwordHash],
        );

        const row = userResult.rows[0];

        if (!row) {
          await client.query("ROLLBACK");
          request.log.error(
            { email: email.toLowerCase() },
            "INSERT conflict fallback SELECT returned 0 rows",
          );
          return reply.status(500).send({
            error: "USER_CONFLICT_LOOKUP_FAILED",
            message:
              "Unable to verify existing account status. Please try again.",
          });
        }

        if (!row.inserted) {
          await client.query("ROLLBACK");
          return reply.status(409).send({
            error: "USER_ALREADY_EXISTS",
            message: "An account with this email already exists.",
          });
        }

        const otp = generateOTP();
        const encryptedOtp: EncryptedOtp = encryptOtp(otp);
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
            recipient: email.toLowerCase(),
            templateName: "account_activation",
            payload: {
              user_name: username,
              otp: encryptedOtp,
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
          await client?.query("ROLLBACK");
        } catch (rollbackError) {
          request.log.error(
            { err: rollbackError },
            "Failed to roll back registration transaction",
          );
        }
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505" &&
          "constraint" in error &&
          error.constraint === "users_username_key"
        ) {
          return reply.status(409).send({
            error: "USERNAME_ALREADY_EXISTS",
            message: "This username is already taken.",
          });
        }
        request.log.error({ err: error }, "Failed to register account");
        return reply
          .code(500)
          .send({ error: "Unable to complete registration" });
      } finally {
        client?.release();
      }

      return reply.code(201).send({ message: "Registration successful" });
    },
  );
};

export default registerRouter;
