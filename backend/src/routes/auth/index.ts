import type { FastifyPluginAsync } from "fastify";
import loginRouter from "./login.js";
import registerRouter from "./register.js";
import refreshRouter from "./refresh.js";
import verifyOtpRouter from "./verifyOtp.js";
import ResendOtpRouter from "./resendOtp.js";
const routeRateLimits = new Map([
  ["/login", { max: 5, timeWindow: "1 minute" }],
  ["/register", { max: 3, timeWindow: "1 hour" }],
  ["/refresh", { max: 10, timeWindow: "1 minute" }],
  ["/verify-otp", { max: 3, timeWindow: "1 minute" }],
  ["/resend-otp", { max: 3, timeWindow: "1 hour" }],
]);

const authRouter: FastifyPluginAsync = async (fastify) => {
  const routeLimitHandlers = new Map<
    string,
    ReturnType<typeof fastify.rateLimit>
  >();
  for (const [routePath, options] of routeRateLimits) {
    routeLimitHandlers.set(routePath, fastify.rateLimit(options));
  }

  fastify.addHook("onRequest", async (request, reply) => {
    if (request.method !== "POST") {
      return;
    }

    const routePath = request.url
      .slice(request.url.lastIndexOf("/"))
      .split("?")[0];
    const rateLimitHandler = routeLimitHandlers.get(routePath);
    if (rateLimitHandler) {
      await rateLimitHandler.call(fastify, request, reply);
    }
  });

  fastify.register(loginRouter);
  fastify.register(registerRouter);
  fastify.register(refreshRouter);
  fastify.register(verifyOtpRouter);
  fastify.register(ResendOtpRouter);
};

export default authRouter;
