import { FastifyPluginAsync } from "fastify";
import { pool } from "@/db.js";
import { generateOTP, hashToken } from "@/utils/token.js";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { randomUUID } from "crypto";
import { PoolClient } from "pg";
import { env } from "@/config/env.js";
import { z } from "zod";
import { EncryptedOtp, encryptOtp } from "@/utils/encryption.js";
const emailJobsRepository = createEmailJobsRepository(pool);

type UserStatus = "unverified" | "verified" | "banned";

const resendOtpSchema = z.object({
  email: z.email(),
});
type ResendOtpBody = z.infer<typeof resendOtpSchema>;

const resendOtp: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: ResendOtpBody }>(
    "/resend-otp",
    async (request, reply) => {
      let client: PoolClient | null = null;
      try {
        const parsedBody = resendOtpSchema.safeParse(request.body);

        if (!parsedBody.success) {
          return reply.code(400).send({ error: "Invalid payload" });
        }

        const email = parsedBody.data.email.toLowerCase();
        client = await pool.connect();
        await client.query("BEGIN");
        const userResult = await client.query<{
          id: string;
          email: string;
          username: string;
          status: UserStatus;
        }>(
          "SELECT id,email,username,status FROM users WHERE email=$1 FOR UPDATE",
          [email],
        );
        const user = userResult.rows[0];
        if (!user) {
          await client.query("ROLLBACK");
          return reply.code(404).send({
            success: false,
            message: "User not found.",
            code: "USER_NOT_FOUND",
          });
        }

        if (user.status === "banned") {
          await client.query("ROLLBACK");
          return reply.code(403).send({
            success: false,
            message: "User account is banned.",
            code: "USER_BANNED",
          });
        }

        if (user.status === "verified") {
          await client.query("ROLLBACK");

          return reply.code(409).send({
            success: false,
            message: "User is already verified.",
            code: "USER_ALREADY_VERIFIED",
          });
        }
        const isActiveOtp = await client.query<{ exist: boolean }>(
          `SELECT EXISTS (
    SELECT 1
    FROM email_verification_otps
    WHERE user_id = $1
      AND expires_at > NOW() + INTERVAL '3 minutes'
) AS exist`,
          [user.id],
        );
        if (isActiveOtp.rows[0].exist) {
          await client.query("ROLLBACK");
          return reply.code(200).send({
            success: true,
            message: "An active OTP already exists.",
            code: "ACTIVE_OTP_EXISTS",
          });
        }

        await client.query(
          "DELETE FROM email_verification_otps WHERE user_id = $1",
          [user.id],
        );

        const otp = generateOTP();
        const encryptedOtp: EncryptedOtp = encryptOtp(otp);
        const hashedOtp = hashToken(otp);
        const challengeId = randomUUID();
        const expiresMinutes = 10;

        await client.query(
          "INSERT INTO email_verification_otps (user_id, otp_hash, challenge_id, expires_at) VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 minute'))",
          [user.id, hashedOtp, challengeId, expiresMinutes],
        );

        await emailJobsRepository.enqueueEmailJob(
          {
            type: "account_activation",
            recipient: user.email,
            templateName: "account_activation",
            payload: {
              user_name: user.username,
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
        return reply.code(202).send({
          success: true,
          message:
            "OTP resend request accepted. The verification email is being processed.",
          code: "OTP_RESEND_ACCEPTED",
        });
      } catch (error) {
        if (client) {
          try {
            await client.query("ROLLBACK");
          } catch (rollbackError) {
            request.log.error(rollbackError, "Transaction rollback failed");
          }
        }

        request.log.error(error, "Resend OTP failed");

        return reply.code(500).send({
          error: "Internal server error",
        });
      } finally {
        client?.release();
      }
    },
  );
};

export default resendOtp;
