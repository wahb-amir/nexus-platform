import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import authRouter from "@/routes/auth/index.js";
import workspaceRouter from "./routes/workspace/index.js";
import helmet from "@fastify/helmet";
import { env } from "@/config/env.js";
export function buildApp() {
  const app = Fastify({
    logger:
      process.env.NODE_ENV === "production"
        ? true
        : {
            transport: {
              target: "pino-pretty",
              options: {
                colorize: true,
                ignore: "pid,hostname",
                singleLine: true,
                translateTime: "SYS:standard",
              },
            },
          },
    trustProxy: env.NODE_ENV === "production" ? true : false,
  });

  app.register(helmet);
  app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute",
  });

  app.register(cookie);
  app.register(authRouter, { prefix: "/api/auth" });
  app.register(workspaceRouter, { prefix: "/api" });

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
