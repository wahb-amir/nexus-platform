
import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.url().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("\n❌ Invalid environment configuration:\n");

  for (const issue of parsed.error.issues) {
    console.error(
      `  - ${issue.path.join(".")}: ${issue.message}`
    );
  }

  console.error("\nBackend startup aborted.\n");

  process.exit(1);
}

export const env = parsed.data;

export type Env = z.infer<typeof envSchema>;
