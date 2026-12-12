import type { FastifyPluginAsync } from "fastify";
import loginRouter from "./login.js";
import registerRouter from "./register.js";
import refreshRouter from "./refresh.js";
const authRouter: FastifyPluginAsync = async (fastify) => {
  fastify.register(loginRouter);
  fastify.register(registerRouter);
  fastify.register(refreshRouter);

};

export default authRouter;
