import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Pool, PoolClient } from "pg";
import { env } from "@/config/env.js";
import { decryptOtp, type EncryptedOtp } from "@/utils/encryption.js";
import { hashToken, verifyJwt } from "@/utils/token.js";
import { getTestPool, TEST_ACCOUNTS } from "../../helpers/database.js";
import { makeRequest } from "../../helpers/request.js";

type RegistrationEmailJobRow = {
  type: string;
  recipient: string;
  idempotency_key: string;
  payload: Record<string, unknown>;
  template_name: string;
  template_version: number;
  template_active: boolean;
  template_subject: string;
  template_html: string | null;
  template_text: string | null;
  otp_hash: string | null;
};

const JSON_HEADERS = { "Content-Type": "application/json" };
const UUID_V4_RE =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const BASE64_RE = /^(?:[A-Za-z\d+/]{4})*(?:[A-Za-z\d+/]{2}==|[A-Za-z\d+/]{3}=)?$/;

function requirePool(): Pool {
  const pool = getTestPool();
  if (!pool) {
    throw new Error("Test database is not initialized.");
  }
  return pool;
}

function isEncryptedOtp(value: unknown): value is EncryptedOtp {
  return (
    typeof value === "object" &&
    value !== null &&
    "algorithm" in value &&
    value.algorithm === "RSA-OAEP-256" &&
    "keyId" in value &&
    typeof value.keyId === "string" &&
    "ciphertext" in value &&
    typeof value.ciphertext === "string"
  );
}

/**
 * Deletes synthetic rows created during tests.
 * Prefer running inside a DB transaction if your app accepts a per-request client;
 * when makeRequest hits an out-of-process server, scoped cleanup keeps runs idempotent.
 */
async function cleanupTestArtifacts(emails: string[]): Promise<void> {
  const pool = requirePool();
  const normalized = [...new Set(emails.map((e) => e.toLowerCase()))];
  if (normalized.length === 0) return;

  await pool.query(
    `DELETE FROM email_jobs
     WHERE recipient = ANY($1::text[])`,
    [normalized],
  );
  await pool.query(
    `DELETE FROM email_verification_otps
     WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))`,
    [normalized],
  );
  await pool.query(
    `DELETE FROM sessions
     WHERE user_id IN (SELECT id FROM users WHERE email = ANY($1::text[]))`,
    [normalized],
  );
  await pool.query(
    `DELETE FROM users
     WHERE email = ANY($1::text[])`,
    [normalized],
  );
}

async function verifyRegistrationEmailJob(
  username: string,
  email: string,
  createdAfter: Date,
): Promise<void> {
  const pool = requirePool();
  const normalizedEmail = email.toLowerCase();

  const result = await pool.query<RegistrationEmailJobRow>(
    `SELECT
       j.type,
       j.recipient,
       j.idempotency_key,
       j.payload,
       t.name AS template_name,
       t.version AS template_version,
       t.is_active AS template_active,
       t.subject AS template_subject,
       t.html_content AS template_html,
       t.text_content AS template_text,
       o.otp_hash
     FROM email_jobs j
     JOIN email_templates t ON t.id = j.template_id
     LEFT JOIN users u ON u.email = j.recipient
     LEFT JOIN email_verification_otps o
       ON o.user_id = u.id
       AND o.challenge_id::text = j.payload->>'challenge_id'
     WHERE j.recipient = $1
       AND j.type = 'account_activation'
       AND j.created_at >= $2::timestamptz - interval '5 seconds'`,
    [normalizedEmail, createdAfter.toISOString()],
  );

  expect(result.rows).toHaveLength(1);
  const job = result.rows[0]!;

  expect(job).toMatchObject({
    type: "account_activation",
    recipient: normalizedEmail,
    template_name: "account_activation",
    template_active: true,
    template_version: expect.any(Number),
  });

  const templateVariables = [
    job.template_subject,
    job.template_html,
    job.template_text,
  ]
    .filter((content): content is string => content !== null)
    .flatMap((content) =>
      [...content.matchAll(/{{\s*([\w.]+)\s*}}/g)].map(
        (match) => match[1]!.split(".")[0]!,
      ),
    );
  expect(Object.keys(job.payload).sort()).toEqual(
    [...new Set(templateVariables)].sort(),
  );

  const challengeId = job.payload.challenge_id;
  expect(challengeId).toEqual(expect.stringMatching(UUID_V4_RE));
  expect(job.idempotency_key).toBe(`account_activation:${challengeId}`);
  expect(job.payload).toMatchObject({
    user_name: username,
    expires_in: "10 minutes",
    verification_url: `http://localhost:3000/activate?challengeId=${challengeId}`,
    year: expect.any(Number),
  });

  const encryptedOtp = job.payload.otp;
  if (!isEncryptedOtp(encryptedOtp)) {
    throw new Error("Registration email OTP is not encrypted.");
  }
  expect(encryptedOtp).toEqual({
    algorithm: "RSA-OAEP-256",
    keyId: env.OTP_ENCRYPTION_KEY_ID,
    ciphertext: expect.stringMatching(BASE64_RE),
  });

  const otp = decryptOtp(encryptedOtp).toString("utf8");
  expect(otp).toMatch(/^\d{6}$/);
  expect(job.otp_hash).toBe(hashToken(otp));
}

async function getSessionCount(email: string): Promise<number> {
  const pool = requirePool();
  const result = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE u.email = $1`,
    [email.toLowerCase()],
  );
  return result.rows[0]!.count;
}

const postLogin = (
  payload: Record<string, string>,
  options?: { headers?: Record<string, string> },
) =>
  makeRequest("/api/auth/login", "POST", payload, {
    ...options,
    headers: { ...JSON_HEADERS, ...options?.headers },
  });

const postRegister = (
  payload: Record<string, string>,
  options?: { headers?: Record<string, string> },
) =>
  makeRequest("/api/auth/register", "POST", payload, {
    ...options,
    headers: { ...JSON_HEADERS, ...options?.headers },
  });

describe("Auth routes", () => {
  const dynamicEmails: string[] = [];

  beforeEach(async () => {
    await cleanupTestArtifacts([TEST_ACCOUNTS.registerNew.email]);
  });

  afterEach(async () => {
    await cleanupTestArtifacts([
      TEST_ACCOUNTS.registerNew.email,
      ...dynamicEmails,
    ]);
    dynamicEmails.length = 0;
  });

  describe("POST /api/auth/login", () => {
    it("logs in a verified user, sets security cookies, and persists hashed session", async () => {
      const response = await postLogin({
        email: TEST_ACCOUNTS.verified.email,
        password: TEST_ACCOUNTS.verified.password,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ message: "Login successful" });
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.cookies).toHaveLength(3);
      expect(response.cookies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: "refresh_token",
            value: expect.stringMatching(/^[a-f\d]{64}$/i),
            path: "/",
            expires: expect.any(Date),
            httpOnly: true,
            secure: true,
            sameSite: "Strict",
          }),
          expect.objectContaining({
            name: "access_token",
            value: expect.stringMatching(/^[\w-]+\.[\w-]+\.[\w-]+$/),
            path: "/",
            expires: expect.any(Date),
            httpOnly: true,
            secure: true,
            sameSite: "Strict",
          }),
          expect.objectContaining({
            name: "session_id",
            value: expect.stringMatching(UUID_V4_RE),
            path: "/",
            expires: expect.any(Date),
            httpOnly: true,
            secure: true,
            sameSite: "Strict",
          }),
        ]),
      );

      const accessToken = response.cookies.find((c) => c.name === "access_token")!.value;
      const sessionId = response.cookies.find((c) => c.name === "session_id")!.value;
      const refreshToken = response.cookies.find((c) => c.name === "refresh_token")!.value;

      const pool = requirePool();
      const userResult = await pool.query<{ id: string }>(
        "SELECT id FROM users WHERE email = $1",
        [TEST_ACCOUNTS.verified.email],
      );
      const user = userResult.rows[0];
      if (!user) {
        throw new Error("Verified test account was not found.");
      }

      const payload = verifyJwt<{
        sub: string;
        sid: string;
        iss: string;
        aud: string;
      }>(accessToken);
      if (!payload) {
        throw new Error("Access token could not be verified.");
      }
      expect(payload).toMatchObject({
        sub: user.id,
        sid: sessionId,
        iss: "nexus-platform",
        aud: "nexus-platform",
      });

      const sessionResult = await pool.query<{
        user_id: string;
        refresh_token_hash: string;
      }>(
        "SELECT user_id, refresh_token_hash FROM sessions WHERE sid = $1",
        [sessionId],
      );
      expect(sessionResult.rows).toHaveLength(1);
      expect(sessionResult.rows[0]).toEqual({
        user_id: user.id,
        refresh_token_hash: hashToken(refreshToken),
      });
      expect(sessionResult.rows[0]!.refresh_token_hash).not.toBe(refreshToken);
    });

    it("normalizes whitespace and uppercase email on login", async () => {
      const response = await postLogin({
        email: `  ${TEST_ACCOUNTS.verified.email.toUpperCase()}  `,
        password: TEST_ACCOUNTS.verified.password,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ message: "Login successful" });
    });

    it("returns identical 401 responses for unknown email and wrong password without creating sessions", async () => {
      const sessionsBefore = await getSessionCount(TEST_ACCOUNTS.verified.email);

      const unknownEmailRes = await postLogin({
        email: "unknown@example.test",
        password: TEST_ACCOUNTS.verified.password,
      });
      const wrongPasswordRes = await postLogin({
        email: TEST_ACCOUNTS.verified.email,
        password: "WrongPassword123!",
      });

      expect(unknownEmailRes.statusCode).toBe(401);
      expect(unknownEmailRes.json()).toEqual({ error: "Invalid credentials" });
      expect(wrongPasswordRes.statusCode).toBe(401);
      expect(wrongPasswordRes.json()).toEqual(unknownEmailRes.json());
      expect(unknownEmailRes.cookies).toHaveLength(0);
      expect(wrongPasswordRes.cookies).toHaveLength(0);
      expect(await getSessionCount(TEST_ACCOUNTS.verified.email)).toBe(sessionsBefore);
    });

    it.each([
      ["invalid email", { email: "not-an-email", password: TEST_ACCOUNTS.verified.password }],
      ["missing email", { password: TEST_ACCOUNTS.verified.password }],
      ["short password", { email: TEST_ACCOUNTS.verified.email, password: "short" }],
      ["long password", { email: TEST_ACCOUNTS.verified.email, password: "x".repeat(33) }],
    ])("rejects login with %s", async (_case, payload) => {
      const sessionsBefore = await getSessionCount(TEST_ACCOUNTS.verified.email);
      const response = await postLogin(payload);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: "Invalid request body" });
      expect(response.cookies).toHaveLength(0);
      expect(await getSessionCount(TEST_ACCOUNTS.verified.email)).toBe(sessionsBefore);
    });

    it("rejects unverified users with 403", async () => {
      const response = await postLogin({
        email: TEST_ACCOUNTS.unverified.email,
        password: TEST_ACCOUNTS.unverified.password,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: "USER_UNVERIFIED_EXISTS",
        message: "Verify your email before logging in",
      });
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("rejects banned users with 403", async () => {
      const response = await postLogin({
        email: TEST_ACCOUNTS.banned.email,
        password: TEST_ACCOUNTS.banned.password,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: "USER_BANNED",
        message: "This account has been banned",
      });
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });
  });

  describe("POST /api/auth/register", () => {
    it.each([
      [
        "invalid email",
        { username: "testuser", email: "invalid-email", password: "TestPassword123!" },
      ],
      [
        "missing email",
        { username: "testuser", password: "TestPassword123!" },
      ],
      [
        "missing username",
        { email: "test@example.test", password: "TestPassword123!" },
      ],
      [
        "short password",
        { username: "testuser", email: "test@example.test", password: "short" },
      ],
      [
        "long password",
        { username: "testuser", email: "test@example.test", password: "x".repeat(129) },
      ],
      [
        "whitespace-only username",
        { username: "   ", email: "test@example.test", password: "TestPassword123!" },
      ],
    ])("rejects registration with %s", async (_case, payload) => {
      const response = await postRegister(payload);

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: "Invalid request body" });
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
    });

    it("registers a new user and persists an encrypted activation email job", async () => {
      const account = TEST_ACCOUNTS.registerNew;
      const registrationStartedAt = new Date();

      const response = await postRegister({
        username: account.username,
        email: account.email,
        password: account.password,
      });

      expect(response.statusCode).toBe(201);
      expect(response.json()).toEqual({ message: "Registration successful" });
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      await verifyRegistrationEmailJob(
        account.username,
        account.email,
        registrationStartedAt,
      );
    });

    it("rejects duplicate email registration (case-insensitive)", async () => {
      const email = `dup-${Date.now()}@example.test`;
      dynamicEmails.push(email);

      const first = await postRegister({
        username: `user_${Date.now()}_a`,
        email,
        password: "TestPassword123!",
      });
      expect(first.statusCode).toBe(201);

      const duplicate = await postRegister({
        username: `user_${Date.now()}_b`,
        email: email.toUpperCase(),
        password: "TestPassword123!",
      });

      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.cookies).toHaveLength(0);
    });

    it("rejects duplicate username registration", async () => {
      const username = `dup_user_${Date.now()}`;
      const emailA = `${username}_a@example.test`;
      const emailB = `${username}_b@example.test`;
      dynamicEmails.push(emailA, emailB);

      const first = await postRegister({
        username,
        email: emailA,
        password: "TestPassword123!",
      });
      expect(first.statusCode).toBe(201);

      const duplicate = await postRegister({
        username,
        email: emailB,
        password: "TestPassword123!",
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.cookies).toHaveLength(0);
    });
  });
});