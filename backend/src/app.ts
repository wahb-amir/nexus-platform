import { STATUS_CODES } from "node:http";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import authRouter from "@/routes/auth/index.js";
import workspaceRouter from "./routes/workspace/index.js";
import contactRoutes from "./routes/contact/public/index.js";
import helmet from "@fastify/helmet";
import { env } from "@/config/env.js";
export function buildApp() {
  const app = Fastify({
    logger:
      env.NODE_ENV === "test"
        ? { level: "fatal" }
        : env.NODE_ENV === "production"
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

  app.setErrorHandler((error, request, reply) => {
    const candidateStatusCode =
      typeof error === "object" && error !== null && "statusCode" in error
        ? error.statusCode
        : undefined;
    const statusCode =
      typeof candidateStatusCode === "number" &&
      candidateStatusCode >= 400 &&
      candidateStatusCode < 600
        ? candidateStatusCode
        : 500;
    const statusMessage = STATUS_CODES[statusCode] ?? "Internal Server Error";

    if (statusCode >= 500) {
      request.log.error({ err: error }, "Request failed");
    }

    return reply.status(statusCode).send({
      error: statusMessage,
      message: statusCode === 400 ? "Invalid request body" : statusMessage,
      statusCode,
    });
  });

  app.register(helmet);
  app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute",
  });

  app.register(cookie);
  app.register(authRouter, { prefix: "/api/auth" });
  app.register(workspaceRouter, { prefix: "/api" });
  app.register(contactRoutes, { prefix: "/api" });

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
