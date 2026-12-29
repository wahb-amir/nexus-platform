import { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { pool } from "@/db.js";
import { hashToken } from "@/utils/token.js";
import { timingSafeEqual } from "node:crypto";

const verifyOtpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/),
  challengeId: z.uuid(),
});

type VerifyOtpRequestBody = z.infer<typeof verifyOtpSchema>;

const verifyOtp = (otp: string, otpHash: string): boolean => {
  if (!/^[a-f0-9]{64}$/i.test(otpHash)) {
    return false;
  }

  const hashedOtp = Buffer.from(hashToken(otp), "hex");
  const storedHash = Buffer.from(otpHash, "hex");

  if (hashedOtp.length !== 32 || storedHash.length !== 32) {
    return false;
  }

  return timingSafeEqual(hashedOtp, storedHash);
};

const verifyOtpRouter: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: VerifyOtpRequestBody }>(
    "/verify-otp",
    async (request, reply) => {
      const parsedBody = verifyOtpSchema.safeParse(request.body);

      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "Invalid request body",
        });
      }

      const { otp, challengeId } = parsedBody.data;

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const ownerResult = await client.query<{ user_id: string }>(
          `SELECT user_id
           FROM email_verification_otps
           WHERE challenge_id = $1`,
          [challengeId],
        );

        if (ownerResult.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(400).send({
            error: "Invalid or expired verification challenge",
          });
        }

        await client.query(
          "SELECT id FROM users WHERE id = $1 FOR UPDATE",
          [ownerResult.rows[0]!.user_id],
        );

        const result = await client.query(
          `SELECT user_id, otp_hash,attempts,max_attempts
FROM email_verification_otps
WHERE challenge_id = $1
AND attempts < max_attempts
AND expires_at > clock_timestamp()
FOR UPDATE`,
          [challengeId],
        );

        if (result.rowCount === 0) {
          await client.query("ROLLBACK");
          return reply.code(400).send({
            error: "Invalid or expired verification challenge",
          });
        }

        const { user_id, otp_hash } = result.rows[0];

        const isOtpValid = verifyOtp(otp, otp_hash);
        await client.query(
          `UPDATE email_verification_otps
SET attempts = attempts + 1
WHERE challenge_id = $1
AND attempts < max_attempts`,
          [challengeId],
        );

        if (!isOtpValid) {
          await client.query("COMMIT");
          return reply.code(400).send({ error: "Invalid OTP" });
        }

        const updateResult = await client.query(
          `UPDATE users
   SET status = 'verified'
   WHERE id = $1
   AND status = 'unverified'`,
          [user_id],
        );

        if (updateResult.rowCount !== 1) {
          throw new Error("Unable to verify user");
        }

        await client.query(
          `DELETE FROM email_verification_otps
           WHERE challenge_id = $1`,
          [challengeId],
        );

        await client.query("COMMIT");
        return reply.code(200).send({ message: "OTP verified successfully" });
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          request.log.error(
            { err: rollbackError },
            "Failed to roll back registration transaction",
          );
        }
        request.log.error({ err: error }, "Error verifying OTP:");
        return reply.code(500).send({ error: "Internal server error" });
      } finally {
        client.release();
      }
    },
  );
};

export default verifyOtpRouter;
