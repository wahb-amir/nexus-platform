import Fastify from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import authRouter from "@/routes/auth/index.js";
import helmet from '@fastify/helmet';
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

  app.setErrorHandler((error, request, reply) => {
    const isUniqueViolation =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505";
    const errorStatusCode =
      typeof error === "object" && error !== null && "statusCode" in error
        ? error.statusCode
        : undefined;
    const isClientError =
      typeof errorStatusCode === "number" &&
      Number.isInteger(errorStatusCode) &&
      errorStatusCode >= 400 &&
      errorStatusCode < 500;

    if (isUniqueViolation) {
      request.log.warn("Request conflict");
    } else if (isClientError) {
      request.log.warn("Request rejected");
    } else {
      request.log.error({ err: error }, "Request failed");
    }

    const statusCode =
      isUniqueViolation
        ? 409
        : typeof errorStatusCode === "number" &&
            Number.isInteger(errorStatusCode) &&
            errorStatusCode >= 400 &&
            errorStatusCode < 600
          ? errorStatusCode
          : 500;

    return reply.code(statusCode).send({ error: "Request failed" });
  });

  app.register(helmet);
  app.register(rateLimit, {
    max: 100,
    timeWindow: "1 minute",
  });

  app.register(cookie);
  app.register(authRouter, { prefix: "/api/auth" });

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
