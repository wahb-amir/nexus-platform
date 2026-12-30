import { afterAll, beforeAll, inject } from "vitest";
import type { Pool } from "pg";
import type { createTestApp } from "../helpers/create-app.js";
import { connectTestDatabase } from "../helpers/database.js";
import { testEnv } from "../test-env.js";

declare module "vitest" {
  interface ProvidedContext {
    integrationDatabaseUrl: string;
  }
}

let testPool: Pool | undefined;
let backendPool: Pool | undefined;
let app: Awaited<ReturnType<typeof createTestApp>> | undefined;

beforeAll(async () => {
  const connectionString = inject("integrationDatabaseUrl");
  testPool = connectTestDatabase(connectionString);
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
  await testPool?.end();
});
