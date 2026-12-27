import { randomUUID } from "node:crypto";
import { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { verifyPassword } from "@/utils/password.js";
import { pool } from "@/db.js";
import {
  generateOpaqueRefreshToken,
  signJwt,
  hashToken,
} from "@/utils/token.js";

const LoginRequestBodySchema = z.object({
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(8).max(32),
});
const LoginRequestMetadataSchema = z.object({
  userAgent: z.string().max(512).optional(),
  deviceName: z.string().max(128).optional(),
  ip: z.union([z.ipv4(), z.ipv6()]),
});

interface LoginRequestBody {
  email: string;
  password: string;
}

const users: FastifyPluginAsync = async (fastify) => {
  fastify.post<{ Body: LoginRequestBody }>("/login", async (request, reply) => {
    const parsedBody = LoginRequestBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: "Invalid request body" });
    }
    const parsedMetadata = LoginRequestMetadataSchema.safeParse({
      userAgent: request.headers["user-agent"],
      ip: request.ip,
      deviceName: request.headers["x-device-name"],
    });
    if (!parsedMetadata.success) {
      request.log.warn(
        { issues: parsedMetadata.error.issues },
        "Invalid login request metadata",
      );
    }
    const metadata = parsedMetadata.success ? parsedMetadata.data : undefined;

    const { email, password } = parsedBody.data;

    const userRes = await pool.query<{
      id: string;
      password_hash: string;
      status: string;
    }>("SELECT id, password_hash, status FROM users WHERE email = $1", [
      email.toLowerCase().trim(),
    ]);

    if (!userRes.rows.length) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }
    const user = userRes.rows[0];
    if (user.status === "banned") {
      return reply.code(403).send({
        error: "USER_BANNED",
        message: "This account has been banned",
      });
    }
    if (user.status !== "verified") {
      return reply.code(403).send({
        error: "USER_UNVERIFIED_EXISTS",
        message: "Verify your email before logging in",
      });
    }
    const passwordMatch = await verifyPassword(user.password_hash, password);
    if (!passwordMatch) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }

    const refreshToken = generateOpaqueRefreshToken();
    const refreshTokenHash = hashToken(refreshToken);
    const sid = randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO sessions (sid, user_id, refresh_token_hash, device_name, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        sid,
        user.id,
        refreshTokenHash,
        metadata?.deviceName ?? null,
        metadata?.ip ?? null,
        metadata?.userAgent ?? null,
        expiresAt,
      ],
    );
    const accessToken = signJwt({ sub: user.id, sid }, "5m");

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
      expires: new Date(Date.now() + 15 * 60 * 1000),
    });
    reply.setCookie("session_id", sid, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
    });
    return reply.code(200).send({
      message: "Login successful",
    });
  });
};

export default users;
