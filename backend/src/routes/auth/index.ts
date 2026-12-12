import type { FastifyPluginAsync } from "fastify";
import loginRouter from "./login.js";
import registerRouter from "./register.js";
const authRouter: FastifyPluginAsync = async (fastify) => {
  fastify.register(loginRouter);
  fastify.register(registerRouter);

};

export default authRouter;
