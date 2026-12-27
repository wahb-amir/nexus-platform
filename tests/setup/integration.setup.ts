import { afterAll, beforeAll } from "vitest";
import type { Pool } from "pg";
import type { createTestApp } from "../helpers/create-app.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/database.js";
import { testEnv } from "../test-env.js";

let testPool: Pool | undefined;
let backendPool: Pool | undefined;
let app: Awaited<ReturnType<typeof createTestApp>> | undefined;

beforeAll(async () => {
  testPool = await startTestDatabase();
  const connectionString = testPool.options.connectionString;
  if (!connectionString) {
    throw new Error("Test database did not provide a connection string.");
  }
  testEnv.DATABASE_URL = connectionString;

  const { createTestApp } = await import("../helpers/create-app.js");
  app = await createTestApp();
  const db = await import("@/db.js");
  backendPool = db.pool;
});

export function getIntegrationApp(): Awaited<ReturnType<typeof createTestApp>> {
  if (!app) {
    throw new Error("Integration app has not been initialized.");
  }
  return app;
}

afterAll(async () => {
  await app?.close();
  await backendPool?.end();
  await stopTestDatabase();
});