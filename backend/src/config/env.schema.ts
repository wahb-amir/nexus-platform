import { z } from "zod";

export const envSchema = z.object({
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
  OTP_ENCRYPTION_KEY_ID: z.string().trim().min(1),
});

export const BACKEND_ENV_FIELDS = [
  ...Object.keys(envSchema.shape),
  "JWT_SECRET",
  "JWT_PUBLIC_KEY",
  "OTP_ENCRYPTION_PRIVATE_KEY",
  "OTP_ENCRYPTION_PUBLIC_KEY",
] as const;
