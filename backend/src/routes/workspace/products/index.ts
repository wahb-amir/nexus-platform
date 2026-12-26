import type { FastifyPluginAsync } from "fastify";
import { pool } from "@/db.js";
import { z } from "zod";

function createSlug(name: string): string {
    return name
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
}

const ProductBodySchema = z.object({
    name: z.string()
        .trim()
        .min(3)
        .max(128),

    type:z.string(),

    description: z.string()
        .trim()
        .max(2000)
        .optional(),

    status: z.enum([
        "active",
        "inactive",
        "archived",
    ]).default("active"),
}).strict();

const workspaceProductsRoutes: FastifyPluginAsync = async (fastify) => {

    fastify.post("/workspace/create-product", async (request, reply) => {

        const userId = request.user?.id;
        const workspacePermission = request.workspaceAccess;

        if(!workspacePermission || !workspacePermission.exists) {
            return reply.code(404).send({
                error: "Workspace not found",
            });
        }

        if(!workspacePermission.role || !["owner", "admin"].includes(workspacePermission.role)) {
            return reply.code(403).send({
                error: "Insufficient permissions",
            });
        }

        if (!userId) {
            return reply.code(401).send({
                error: "Unauthorized",
            });
        }

        const parsedBody = ProductBodySchema.safeParse(request.body);

        if (!parsedBody.success) {
            return reply.code(400).send({
                error: "Invalid request body",
                issues: parsedBody.error.issues,
            });
        }

        const {
            name,
            type,
            description,
            status,
        } = parsedBody.data;
        const workspaceId = workspacePermission.workspaceId;

        const slug = createSlug(name);

        if (!slug) {
            return reply.code(400).send({
                error: "Product name cannot generate a valid slug",
            });
        }

        try {
            const result = await pool.query(
                `INSERT INTO products (
                    workspace_id,
                    name,
                    type,
                    description,
                    status,
                    slug
                )
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING
                    id,
                    workspace_id,
                    name,
                    type,
                    description,
                    status,
                    slug,
                    created_at`,
                [
                    workspaceId,
                    name,
                    type,
                    description ?? null,
                    status,
                    slug,
                ],
            );

            return reply.code(201).send({
                success: true,
                message: "Product created successfully",
                product: result.rows[0],
            });

        } catch (err: unknown) {
            request.log.error(err);

            const code =
                typeof err === "object" && err !== null && "code" in err
                    ? (err as { code?: string }).code
                    : undefined;

            const constraint =
                typeof err === "object" && err !== null && "constraint" in err
                    ? (err as { constraint?: string }).constraint
                    : undefined;

            if (
                code === "23503"
            ) {
                return reply.code(404).send({
                    error: "Workspace not found",
                });
            }

            if (
                code === "23505"
            ) {
                return reply.code(409).send({
                    error: "A product with this slug already exists",
                });
            }

            return reply.code(500).send({
                error: "Internal Server Error",
            });
        }
    });
};

export default workspaceProductsRoutes;