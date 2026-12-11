import Fastify from "fastify";
import cookie from "@fastify/cookie";
import authRouter from "@/routes/auth/index.js";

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
  });

  app.register(cookie);
  app.register(authRouter, { prefix: "/auth" });

  app.get("/health", async () => ({ status: "ok" }));

  return app;
}
