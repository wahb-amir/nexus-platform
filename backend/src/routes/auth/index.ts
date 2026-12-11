import type { FastifyPluginAsync } from "fastify";
import loginRouter from "./login.js";

const authRouter: FastifyPluginAsync = async (fastify) => {
  fastify.register(loginRouter);
};

export default authRouter;
