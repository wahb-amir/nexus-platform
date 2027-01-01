import type { FastifyPluginAsync } from "fastify";
import { authHook } from "@/hooks/auth.js";
import { requireWorkspaceRole } from "@/hooks/workspace-role.js";
import privateContactRoutes from "./private/index.js";
import publicContactRoutes from "./public/index.js";

const contactRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.register(publicContactRoutes);

  fastify.register(async (privateRoutes) => {
    privateRoutes.addHook("onRequest", authHook);
    privateRoutes.addHook(
      "onRequest",
      requireWorkspaceRole(["owner", "admin"]),
    );
    await privateRoutes.register(privateContactRoutes);
  });
};

export default contactRoutes;
