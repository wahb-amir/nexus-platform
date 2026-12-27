import type { FastifyPluginAsync } from "fastify";
import { authHook } from "@/hooks/auth.js";
import { requireWorkspaceRole } from "@/hooks/workspace-role.js";
import workspaceRouter from "./workspace.js";
import WorkspaceProductsRouter from "./products/index.js";
const workspace: FastifyPluginAsync = async (fastify) => {
  fastify.addHook("onRequest", authHook);
  fastify.register(
    async (productRoutes) => {
      productRoutes.addHook(
        "onRequest",
        requireWorkspaceRole(["owner", "admin", "member"]),
      );
      await productRoutes.register(WorkspaceProductsRouter, { prefix: "/" });
    },
    { prefix: "/" },
  );
  fastify.register(workspaceRouter, { prefix: "/" });
};

export default workspace;
