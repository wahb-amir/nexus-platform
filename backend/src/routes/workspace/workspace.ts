import { pool } from "@/db.js";
import type { FastifyPluginAsync } from "fastify";
import {z} from "zod";

function createWorkspaceSlug(workspaceName: string): string {
    return workspaceName.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

interface CreateWorkSpacePayload{
    workspaceName:string,
    description?: string,
}


const workspaceSchema = z.object({
    workspaceName: z.string().min(3).max(50),
    description: z.string().max(200).optional(),
});
const workspaceRouter : FastifyPluginAsync = async (fastify) => {
fastify.post<{ Body: CreateWorkSpacePayload }>("/workspace", async (request, reply) => {
    const parsedBody = workspaceSchema.safeParse(request.body);
    if (!parsedBody.success) {
        return reply.code(400).send({ error: "Invalid request body" });
    }
    const { workspaceName, description } = parsedBody.data;
    const userId = request.user?.id;
    if (!userId) {
        return reply.code(401).send({ error: "Unauthorized" });
    }
    const slug = createWorkspaceSlug(workspaceName);

    try {
        const result = await pool.query(
            "INSERT INTO workspaces (name, description, slug) VALUES ($1, $2, $3) RETURNING id",
            [workspaceName, description || null, slug]
        );
        const workspaceId = result.rows[0].id;
        return reply.code(201).send({ workspaceId });
    } catch (error) {
        request.log.error(error);
        return reply.code(500).send({ error: "Internal server error" });
    }
});

};

export default workspaceRouter;