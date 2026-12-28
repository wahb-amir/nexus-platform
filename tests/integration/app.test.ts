import { describe, expect, it } from "vitest";
import { getIntegrationApp } from "../setup/integration.setup.js";

describe("application integration", () => {
  it("serves the health endpoint through the registered Fastify application", async () => {
    const app = getIntegrationApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("returns sanitized errors for invalid request payloads", async () => {
    const app = getIntegrationApp();
    const malformedJson = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: "{",
      headers: { "content-type": "application/json" },
    });
    const unsupportedMediaType = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: "{",
      headers: { "content-type": "application/text" },
    });
    const contentTypeMismatch = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: "email=test%40example.com&password=password",
      headers: { "content-type": "application/json" },
    });

    expect(malformedJson.statusCode).toBe(400);
    expect(malformedJson.json()).toEqual({
      error: "Bad Request",
      message: "Invalid request body",
      statusCode: 400,
    });
    expect(unsupportedMediaType.statusCode).toBe(415);
    expect(unsupportedMediaType.json()).toEqual({
      error: "Unsupported Media Type",
      message: "Unsupported Media Type",
      statusCode: 415,
    });
    expect(contentTypeMismatch.statusCode).toBe(400);
    expect(contentTypeMismatch.json()).toEqual({
      error: "Bad Request",
      message: "Invalid request body",
      statusCode: 400,
    });
    expect(contentTypeMismatch.body).not.toContain("stack");
  });
});
