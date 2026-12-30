import type { TestProject } from "vitest/node";
import { startTestDatabase, stopTestDatabase } from "../helpers/database.js";

export async function setup(project: TestProject) {
  const pool = await startTestDatabase();
  const connectionString = pool.options.connectionString;
  if (!connectionString) {
    await stopTestDatabase();
    throw new Error("Test database did not provide a connection string.");
  }

  project.provide("integrationDatabaseUrl", connectionString);
  return stopTestDatabase;
}
