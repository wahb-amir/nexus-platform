import { randomUUID } from "node:crypto";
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

const postRefresh = (cookie: string) =>
  makeRequest("/api/auth/refresh", "POST", undefined, {
    headers: { cookie },
  });

function expectInvalidRefresh(
  response: Awaited<ReturnType<typeof postRefresh>>,
): void {
  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual({ error: "Invalid or expired session" });
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.cookies).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "refresh_token", value: "" }),
      expect.objectContaining({ name: "access_token", value: "" }),
      expect.objectContaining({ name: "session_id", value: "" }),
    ]),
  );
}

describe("Auth routes", () => {
  const dynamicEmails: string[] = [];
  const refreshSessionIds: string[] = [];

  async function createRefreshSession(options: {
    refreshToken?: string;
    userEmail?: string;
    createdAt?: Date;
    expiresAt?: Date;
    revoked?: boolean;
  } = {}): Promise<{
    sessionId: string;
    userId: string;
    refreshToken: string;
    expiresAt: Date;
  }> {
    const sessionId = randomUUID();
    const refreshToken = options.refreshToken ?? "a".repeat(64);
    refreshSessionIds.push(sessionId);

    const result = await requirePool().query<{
      user_id: string;
      expires_at: Date;
    }>(
      `INSERT INTO sessions (
         sid, user_id, refresh_token_hash, created_at, expires_at, revoked_at
       )
       SELECT $1, id, $3,
              COALESCE($4::timestamptz, NOW()),
              COALESCE($5::timestamptz, NOW() + INTERVAL '7 days'),
              $6
       FROM users
       WHERE email = $2
       RETURNING user_id, expires_at`,
      [
        sessionId,
        options.userEmail ?? TEST_ACCOUNTS.verified.email,
        hashToken(refreshToken),
        options.createdAt ?? null,
        options.expiresAt ?? null,
        options.revoked ? new Date() : null,
      ],
    );
    const session = result.rows[0];
    if (!session) {
      throw new Error("Verified test account was not found.");
    }

    return {
      sessionId,
      userId: session.user_id,
      refreshToken,
      expiresAt: session.expires_at,
    };
  }

  async function installRefreshSessionMutation(
    sessionId: string,
    mutation: "delete" | "revoke" | "expire",
  ): Promise<() => Promise<void>> {
    const pool = requirePool();
    const suffix = sessionId.replaceAll("-", "");
    const triggerName = `mutate_refresh_session_${suffix}`;
    const functionName = `mutate_refresh_session_fn_${suffix}`;
    const mutationSql = {
      delete: "DELETE FROM sessions WHERE sid = NEW.sid;",
      revoke:
        "UPDATE sessions SET revoked_at = clock_timestamp() WHERE sid = NEW.sid;",
      expire: `UPDATE sessions
               SET created_at = clock_timestamp() - INTERVAL '1 day',
                   expires_at = clock_timestamp() - INTERVAL '1 second'
               WHERE sid = NEW.sid;`,
    }[mutation];

    await pool.query(`
      CREATE FUNCTION ${functionName}() RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        IF NEW.sid = '${sessionId}'::uuid THEN
          ${mutationSql}
        END IF;
        RETURN NEW;
      END;
      $body$
    `);
    try {
      await pool.query(`
        CREATE TRIGGER ${triggerName}
        AFTER INSERT ON session_refresh_token_history
        FOR EACH ROW EXECUTE FUNCTION ${functionName}()
      `);
    } catch (error) {
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
      throw error;
    }

    return async () => {
      await pool.query(
        `DROP TRIGGER IF EXISTS ${triggerName} ON session_refresh_token_history`,
      );
      await pool.query(`DROP FUNCTION IF EXISTS ${functionName}()`);
    };
  }

  beforeEach(async () => {
    await cleanupTestArtifacts([TEST_ACCOUNTS.registerNew.email]);
  });

  afterEach(async () => {
    for (const sessionId of refreshSessionIds) {
      await requirePool().query("DELETE FROM sessions WHERE sid = $1", [
        sessionId,
      ]);
    }
    refreshSessionIds.length = 0;
    await cleanupTestArtifacts([
      TEST_ACCOUNTS.registerNew.email,
      ...dynamicEmails,
    ]);
    dynamicEmails.length = 0;
  });

  describe("POST /api/auth/refresh", () => {
    it("supports sequential token rotations and rejects reuse of a consumed token", async () => {
      const pool = requirePool();
      const session = await createRefreshSession();
      const consumedTokens: string[] = [];
      let refreshToken = session.refreshToken;

      for (let rotation = 0; rotation < 3; rotation += 1) {
        const response = await postRefresh(
          `refresh_token=${refreshToken}; session_id=${session.sessionId}`,
        );

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ message: "Session refreshed" });
        expect(response.headers["cache-control"]).toBe("no-store");
        const refreshCookie = response.cookies.find(
          (item) => item.name === "refresh_token",
        )!;
        const accessCookie = response.cookies.find(
          (item) => item.name === "access_token",
        )!;
        expect(refreshCookie).toMatchObject({
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "Strict",
          expires: expect.any(Date),
        });
        expect(accessCookie).toMatchObject({
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "Strict",
          expires: expect.any(Date),
        });
        if (!(refreshCookie.expires instanceof Date)) {
          throw new Error("Refresh cookie expiration was not set.");
        }
        if (!(accessCookie.expires instanceof Date)) {
          throw new Error("Access cookie expiration was not set.");
        }
        expect(
          Math.abs(refreshCookie.expires.getTime() - session.expiresAt.getTime()),
        ).toBeLessThan(1000);
        expect(refreshCookie.value).toMatch(/^[a-f\d]{64}$/i);
        expect(refreshCookie.value).not.toBe(refreshToken);
        expect(accessCookie.expires.getTime()).toBeGreaterThan(Date.now());

        const accessPayload = verifyJwt<{
          sub: string;
          sid: string;
          iat: number;
          exp: number;
        }>(accessCookie.value);
        expect(accessPayload).not.toBeNull();
        if (!accessPayload) {
          throw new Error("Refreshed access token could not be verified.");
        }
        expect(accessPayload).toMatchObject({
          sub: session.userId,
          sid: session.sessionId,
        });
        expect(accessPayload.exp - accessPayload.iat).toBe(5 * 60);
        expect(accessPayload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
        expect(
          Math.abs(accessCookie.expires.getTime() - accessPayload.exp * 1000),
        ).toBeLessThan(1500);

        consumedTokens.push(refreshToken);
        refreshToken = refreshCookie.value;
      }

      const persistedSession = await pool.query<{
        refresh_token_hash: string;
      }>("SELECT refresh_token_hash FROM sessions WHERE sid = $1", [
        session.sessionId,
      ]);
      expect(persistedSession.rows[0]?.refresh_token_hash).toBe(
        hashToken(refreshToken),
      );

      const consumedTokenRows = await pool.query<{ refresh_token_hash: string }>(
        `SELECT refresh_token_hash
         FROM session_refresh_token_history
         WHERE sid = $1`,
        [session.sessionId],
      );
      expect(consumedTokenRows.rows).toHaveLength(3);
      expect(consumedTokenRows.rows).toEqual(
        expect.arrayContaining(
          consumedTokens.map((token) => ({
            refresh_token_hash: hashToken(token),
          })),
        ),
      );

      const retry = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expect(retry.statusCode).toBe(409);
      expect(retry.json()).toEqual({
        error: "Refresh recently completed; retry with the updated cookies",
      });
    });

    it.each([
      ["missing refresh token", () => `session_id=${randomUUID()}`],
      ["missing session ID", () => `refresh_token=${"a".repeat(64)}`],
      [
        "empty refresh token",
        () => `refresh_token=; session_id=${randomUUID()}`,
      ],
      [
        "empty session ID",
        () => `refresh_token=${"a".repeat(64)}; session_id=`,
      ],
      [
        "whitespace-only refresh token",
        () => `refresh_token=%20%20; session_id=${randomUUID()}`,
      ],
      [
        "malformed refresh token",
        () => `refresh_token=not-a-refresh-token; session_id=${randomUUID()}`,
      ],
    ])("rejects %s and clears auth cookies", async (_case, makeCookie) => {
      const response = await postRefresh(makeCookie());
      expectInvalidRefresh(response);
    });

    it("rejects a session belonging to a deleted user", async () => {
      const pool = requirePool();
      const unique = randomUUID().replaceAll("-", "");
      const email = `refresh_deleted_${unique}@example.test`;
      const username = `refresh_deleted_${unique}`;
      dynamicEmails.push(email);
      const insertedUser = await pool.query<{ id: string }>(
        `INSERT INTO users (username, email, password_hash, status)
         VALUES ($1, $2, 'unused-test-hash', 'verified')
         RETURNING id`,
        [username, email],
      );
      const user = insertedUser.rows[0];
      if (!user) {
        throw new Error("Could not create deleted-user test account.");
      }

      const session = await createRefreshSession({ userEmail: email });
      await pool.query("DELETE FROM users WHERE id = $1", [user.id]);

      const response = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expectInvalidRefresh(response);
    });

    it.each([
      ["unverified", TEST_ACCOUNTS.unverified.email],
      ["banned", TEST_ACCOUNTS.banned.email],
    ])("rejects a %s user account", async (_status, email) => {
      const session = await createRefreshSession({ userEmail: email });
      const response = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expectInvalidRefresh(response);
    });

    it("rejects a valid token with an unknown session ID", async () => {
      const response = await postRefresh(
        `refresh_token=${"a".repeat(64)}; session_id=${randomUUID()}`,
      );
      expectInvalidRefresh(response);
    });

    it("rejects a refresh token whose hash does not match the session", async () => {
      const session = await createRefreshSession();
      const response = await postRefresh(
        `refresh_token=${"b".repeat(64)}; session_id=${session.sessionId}`,
      );
      expectInvalidRefresh(response);

      const persistedSession = await requirePool().query<{
        refresh_token_hash: string;
        revoked_at: Date | null;
      }>("SELECT refresh_token_hash, revoked_at FROM sessions WHERE sid = $1", [
        session.sessionId,
      ]);
      expect(persistedSession.rows[0]).toEqual({
        refresh_token_hash: hashToken(session.refreshToken),
        revoked_at: null,
      });
    });

    it("rejects an expired session", async () => {
      const now = Date.now();
      const session = await createRefreshSession({
        createdAt: new Date(now - 2 * 24 * 60 * 60 * 1000),
        expiresAt: new Date(now - 24 * 60 * 60 * 1000),
      });

      const response = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expectInvalidRefresh(response);
    });

    it("rejects a revoked session", async () => {
      const session = await createRefreshSession({ revoked: true });

      const response = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expectInvalidRefresh(response);
    });

    it("serializes simultaneous refresh requests so only one rotates the token", async () => {
      const session = await createRefreshSession();
      const cookie = `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`;
      const responses = await Promise.all([
        postRefresh(cookie),
        postRefresh(cookie),
      ]);

      expect(responses.map((response) => response.statusCode).sort()).toEqual([
        200, 409,
      ]);
      const successfulResponse = responses.find(
        (response) => response.statusCode === 200,
      )!;
      const rotatedToken = successfulResponse.cookies.find(
        (item) => item.name === "refresh_token",
      )!.value;
      const persistedSession = await requirePool().query<{
        refresh_token_hash: string;
      }>("SELECT refresh_token_hash FROM sessions WHERE sid = $1", [
        session.sessionId,
      ]);
      expect(persistedSession.rows[0]?.refresh_token_hash).toBe(
        hashToken(rotatedToken),
      );
    });

    it("rolls back the refresh transaction if token history insertion fails", async () => {
      const pool = requirePool();
      const session = await createRefreshSession();
      const conflictingSession = await createRefreshSession({
        refreshToken: "b".repeat(64),
      });
      const originalHash = hashToken(session.refreshToken);

      await pool.query(
        `INSERT INTO session_refresh_token_history (refresh_token_hash, sid)
         VALUES ($1, $2)`,
        [originalHash, conflictingSession.sessionId],
      );

      const failedRefresh = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expect(failedRefresh.statusCode).toBe(500);

      const unchangedSession = await pool.query<{
        refresh_token_hash: string;
      }>("SELECT refresh_token_hash FROM sessions WHERE sid = $1", [
        session.sessionId,
      ]);
      expect(unchangedSession.rows[0]?.refresh_token_hash).toBe(originalHash);
      const conflictingHistory = await pool.query<{ sid: string }>(
        "SELECT sid FROM session_refresh_token_history WHERE refresh_token_hash = $1",
        [originalHash],
      );
      expect(conflictingHistory.rows).toEqual([
        { sid: conflictingSession.sessionId },
      ]);

      await pool.query(
        "DELETE FROM session_refresh_token_history WHERE refresh_token_hash = $1",
        [originalHash],
      );
      const retriedRefresh = await postRefresh(
        `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
      );
      expect(retriedRefresh.statusCode).toBe(200);
    });

    it("rolls back when the session is deleted during refresh", async () => {
      const pool = requirePool();
      const session = await createRefreshSession();
      const removeMutation = await installRefreshSessionMutation(
        session.sessionId,
        "delete",
      );

      try {
        const response = await postRefresh(
          `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
        );
        expectInvalidRefresh(response);

        const restoredSession = await pool.query<{
          refresh_token_hash: string;
        }>("SELECT refresh_token_hash FROM sessions WHERE sid = $1", [
          session.sessionId,
        ]);
        expect(restoredSession.rows[0]?.refresh_token_hash).toBe(
          hashToken(session.refreshToken),
        );
        const rolledBackHistory = await pool.query(
          "SELECT 1 FROM session_refresh_token_history WHERE sid = $1",
          [session.sessionId],
        );
        expect(rolledBackHistory.rows).toHaveLength(0);
      } finally {
        await removeMutation();
      }
    });

    it("rejects a session revoked during refresh", async () => {
      const session = await createRefreshSession();
      const removeMutation = await installRefreshSessionMutation(
        session.sessionId,
        "revoke",
      );

      try {
        const response = await postRefresh(
          `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
        );
        expectInvalidRefresh(response);

        const persistedSession = await requirePool().query<{
          refresh_token_hash: string;
          revoked_at: Date | null;
        }>(
          "SELECT refresh_token_hash, revoked_at FROM sessions WHERE sid = $1",
          [session.sessionId],
        );
        expect(persistedSession.rows[0]).toEqual({
          refresh_token_hash: hashToken(session.refreshToken),
          revoked_at: null,
        });
      } finally {
        await removeMutation();
      }
    });

    it("rejects a session that expires during refresh", async () => {
      const session = await createRefreshSession();
      const removeMutation = await installRefreshSessionMutation(
        session.sessionId,
        "expire",
      );

      try {
        const response = await postRefresh(
          `refresh_token=${session.refreshToken}; session_id=${session.sessionId}`,
        );
        expectInvalidRefresh(response);

        const persistedSession = await requirePool().query<{
          refresh_token_hash: string;
          expires_at: Date;
        }>(
          "SELECT refresh_token_hash, expires_at FROM sessions WHERE sid = $1",
          [session.sessionId],
        );
        expect(persistedSession.rows[0]?.refresh_token_hash).toBe(
          hashToken(session.refreshToken),
        );
        expect(persistedSession.rows[0]?.expires_at.getTime()).toBeGreaterThan(
          Date.now(),
        );
      } finally {
        await removeMutation();
      }
    });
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