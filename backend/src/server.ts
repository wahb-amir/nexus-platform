import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { pool } from "./db.js";
const app = buildApp();

try {
  await pool.query("SELECT 1");
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error(error, "Server startup failed");
  process.exitCode = 1;
  await pool.end();
}
