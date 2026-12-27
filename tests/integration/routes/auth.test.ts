import { describe, expect, it } from "vitest";
import { verifyJwt } from "@/utils/token.js";
import { getTestPool, TEST_ACCOUNTS } from "../../helpers/database.js";
import { getIntegrationApp } from "../../setup/integration.setup.js";

describe("Auth routes", () => {
  it("Login verified user", async () => {
    const response = await getIntegrationApp().inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        email: TEST_ACCOUNTS.verified.email,
        password: TEST_ACCOUNTS.verified.password,
      },
      headers:{
        "Content-Type": "application/json"
      }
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
    expect(sessionId).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
    );
  });
  it("Login unverified user", async () => {
    const response = await getIntegrationApp().inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        email: TEST_ACCOUNTS.unverified.email,
        password: TEST_ACCOUNTS.unverified.password,
      },
      headers:{
        "Content-Type": "application/json"
      }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "USER_UNVERIFIED_EXISTS",
      message: "Verify your email before logging in",
    });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });
  it("Login banned user", async () => {
    const response = await getIntegrationApp().inject({
      method: "POST",
      url: "/api/auth/login",
      payload: {
        email: TEST_ACCOUNTS.banned.email,
        password: TEST_ACCOUNTS.banned.password,
      },
      headers:{
        "Content-Type": "application/json"
      }
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({
      error: "USER_BANNED",
      message: "This account has been banned",
    });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });
});