import { generateKeyPairSync } from "node:crypto";

const { privateKey: jwtPrivateKey, publicKey: jwtPublicKey } =
  generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
const {
  privateKey: otpPrivateKey,
  publicKey: otpPublicKey,
} = generateKeyPairSync("rsa", {
  modulusLength: 3072,
});

export const testEnv = {
  NODE_ENV: "test",
  PORT: 4000,
  HOST: "127.0.0.1",
  DATABASE_URL: "postgres://test:test@localhost:5432/test",
  EMAIL_FROM: "test@example.com",
  RESEND_API_KEY: "re_test_key",
  APP_URL: "http://localhost:3000",
  OTP_ENCRYPTION_KEY_ID: "test-otp-key",
  JWT_SECRET: jwtPrivateKey.export({
    type: "pkcs8",
    format: "pem",
  }),
  JWT_PUBLIC_KEY: jwtPublicKey.export({
    type: "spki",
    format: "pem",
  }),
  OTP_ENCRYPTION_PRIVATE_KEY: otpPrivateKey.export({
    type: "pkcs8",
    format: "pem",
  }),
  OTP_ENCRYPTION_PUBLIC_KEY: otpPublicKey.export({
    type: "spki",
    format: "pem",
  }),
};
