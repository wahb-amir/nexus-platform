import type { FastifyPluginAsync } from "fastify";
import { authHook } from "@/hooks/auth.js";
import workspaceRouter from "./workspace.js";

const workspace: FastifyPluginAsync = async (fastify) => {
    fastify.addHook("onRequest",authHook)
    fastify.register(workspaceRouter, { prefix: "/workspace" });
};

export default workspace;
