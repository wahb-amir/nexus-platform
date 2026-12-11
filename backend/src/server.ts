import { buildApp } from "@/app.js";
import { env } from "@/config/env.js";
import { pool } from "@/db.js";
import authRoutes from "@/routes/auth/index.js";
const app = buildApp();

try {
  await pool.query("SELECT 1");
  app.register(authRoutes, { prefix: "/api/auth" });
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error(error, "Server startup failed");
  process.exitCode = 1;
  await pool.end();
}
