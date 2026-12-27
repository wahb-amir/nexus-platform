import "dotenv/config";
import { readFileSync } from "node:fs";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z
    .url()
    .default("postgres://postgres:password@localhost:5432/nexus?schema=public"),
  EMAIL_FROM: z.string(),
  RESEND_API_KEY: z.string().min(1),
  APP_URL: z.url(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("\n❌ Invalid environment configuration:\n");

  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }

  console.error("\nBackend startup aborted.\n");

  process.exit(1);
}

function readJwtKey(filename: "private.pem" | "public.pem"): string {
  try {
    const key = readFileSync(
      new URL(`../../keys/${filename}`, import.meta.url),
      "utf8",
    );
    if (!key.trim()) {
      throw new Error("key file is empty");
    }
    return key;
  } catch (error) {
    throw new Error(
      `Unable to load backend/keys/${filename}. Generate a key pair with "node backend/scripts/create_keys.cjs" from the repository root.`,
      { cause: error },
    );
  }
}

export const env = {
  ...parsed.data,
  JWT_SECRET: readJwtKey("private.pem"),
  JWT_PUBLIC_KEY: readJwtKey("public.pem"),
};

export type Env = z.infer<typeof envSchema> & {
  JWT_SECRET: string;
  JWT_PUBLIC_KEY: string;
};
