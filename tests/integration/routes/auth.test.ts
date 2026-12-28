import { describe, expect, it } from "vitest";
import { hashToken, verifyJwt } from "@/utils/token.js";
import { getTestPool, TEST_ACCOUNTS } from "../../helpers/database.js";
import { makeRequest } from "../../helpers/request.js";

async function getSessionCount(email: string): Promise<number> {
  const pool = getTestPool();
  if (!pool) {
    throw new Error("Test database is not initialized.");
  }

  const result = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE u.email = $1`,
    [email],
  );
  return result.rows[0]!.count;
}

const postLogin = (
  payload: Record<string, string>,
  options?: { headers?: Record<string, string> },
) => makeRequest("/api/auth/login", "POST", payload, options);

const postRegister = (
  payload: Record<string, string>,
  options?: { headers?: Record<string, string> },
) => makeRequest("/api/auth/register", "POST", payload, options);

describe("Auth routes", () => {
  it("Login verified user", async () => {
    const response = await postLogin(
      {
        email: TEST_ACCOUNTS.verified.email,
        password: TEST_ACCOUNTS.verified.password,
      },
      { headers: { "Content-Type": "application/json" } },
    );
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
          value: expect.stringMatching(
            /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
          ),
          path: "/",
          expires: expect.any(Date),
          httpOnly: true,
          secure: true,
          sameSite: "Strict",
        }),
      ]),
    );

    const accessToken = response.cookies.find(
      (cookie) => cookie.name === "access_token",
    )!.value;
    const sessionId = response.cookies.find(
      (cookie) => cookie.name === "session_id",
    )!.value;
    const refreshToken = response.cookies.find(
      (cookie) => cookie.name === "refresh_token",
    )!.value;
    const pool = getTestPool();
    if (!pool) {
      throw new Error("Test database is not initialized.");
    }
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
    expect(sessionId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
  });
  it("Login with normalized email", async () => {
    const response = await postLogin({
      email: `  ${TEST_ACCOUNTS.verified.email.toUpperCase()}  `,
      password: TEST_ACCOUNTS.verified.password,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ message: "Login successful" });
  });
  it("Login with unknown email and wrong password returns the same error", async () => {
    const sessionCountBefore = await getSessionCount(
      TEST_ACCOUNTS.verified.email,
    );
    const unknownEmailResponse = await postLogin({
      email: "unknown@example.test",
      password: TEST_ACCOUNTS.verified.password,
    });
    const wrongPasswordResponse = await postLogin({
      email: TEST_ACCOUNTS.verified.email,
      password: "WrongPassword123!",
    });

    expect(unknownEmailResponse.statusCode).toBe(401);
    expect(unknownEmailResponse.json()).toEqual({ error: "Invalid credentials" });
    expect(wrongPasswordResponse.statusCode).toBe(401);
    expect(wrongPasswordResponse.json()).toEqual(unknownEmailResponse.json());
    expect(unknownEmailResponse.cookies).toHaveLength(0);
    expect(wrongPasswordResponse.cookies).toHaveLength(0);
    expect(await getSessionCount(TEST_ACCOUNTS.verified.email)).toBe(
      sessionCountBefore,
    );
  });
  it.each([
    [
      "invalid email",
      {
        email: "not-an-email",
        password: TEST_ACCOUNTS.verified.password,
      },
    ],
    [
      "missing email",
      { password: TEST_ACCOUNTS.verified.password },
    ],
    [
      "short password",
      { email: TEST_ACCOUNTS.verified.email, password: "short" },
    ],
    [
      "long password",
      {
        email: TEST_ACCOUNTS.verified.email,
        password: "x".repeat(33),
      },
    ],
  ])("Rejects login with %s", async (_case, payload) => {
    const sessionCountBefore = await getSessionCount(
      TEST_ACCOUNTS.verified.email,
    );
    const response = await postLogin(payload);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid request body" });
    expect(response.cookies).toHaveLength(0);
    expect(await getSessionCount(TEST_ACCOUNTS.verified.email)).toBe(
      sessionCountBefore,
    );
  });
  it("Login unverified user", async () => {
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
  it("Login banned user", async () => {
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

  it("Register with invalid email", async () => {
    const response = await postRegister({
      username: "testuser",
      email: "invalid-email",
      password: "TestPassword123!",
    },
    {
      headers: { "Content-Type": "application/json" }
    }
  );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid request body" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("Register with short password", async () => {
    const response = await postRegister({
      username: "testuser",
      email: "test@example.com",
      password: "short",
    },
    {
      headers: { "Content-Type": "application/json" }
    }
  );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "Invalid request body" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("Register new user", async () => {
    const response = await postRegister({
      username: TEST_ACCOUNTS.registerNew.username,
      email: TEST_ACCOUNTS.registerNew.email,
      password: TEST_ACCOUNTS.registerNew.password,
    },
    {
      headers: { "Content-Type": "application/json" }
    }
  );
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ message: "Registration successful" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });
})