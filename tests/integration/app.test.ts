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
});
