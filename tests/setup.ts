import { vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "P-256",
});

vi.mock("@/config/env.js", () => ({
  env: {
    NODE_ENV: "test",
    PORT: 4000,
    HOST: "127.0.0.1",
    DATABASE_URL: "postgres://test:test@localhost:5432/test",
    EMAIL_FROM: "test@example.com",
    RESEND_API_KEY: "test-key",
    APP_URL: "http://localhost:3000",

    JWT_SECRET: privateKey.export({
      type: "pkcs8",
      format: "pem",
    }),

    JWT_PUBLIC_KEY: publicKey.export({
      type: "spki",
      format: "pem",
    }),
  },
}));