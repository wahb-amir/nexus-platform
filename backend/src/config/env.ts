import "dotenv/config";
import { config as loadEnv } from "dotenv";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

loadEnv({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
});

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
  OTP_ENCRYPTION_KEY_ID: z.string().trim().min(1),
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


type JwtKeyFilename = "private.pem" | "public.pem";
type OtpKeyFilename = "otp-worker-private.pem" | "otp-api-public.pem";

function readKeyFile(filename: string): string {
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

function assertKeyPairMatches(
  privateKey: KeyObject,
  publicKey: KeyObject,
  options: {
    expectedType: "ec" | "rsa";
    algorithm?: Parameters<typeof sign>[0];
    minModulusLength?: number;
  },
): void {
  if (
    privateKey.asymmetricKeyType !== options.expectedType ||
    publicKey.asymmetricKeyType !== options.expectedType
  ) {
    throw new Error(
      `Key pair type mismatch: expected ${options.expectedType}, got private=${privateKey.asymmetricKeyType} and public=${publicKey.asymmetricKeyType}.`,
    );
  }

  if (options.minModulusLength) {
    const privBits = privateKey.asymmetricKeyDetails?.modulusLength;
    const pubBits = publicKey.asymmetricKeyDetails?.modulusLength;
    if (
      (privBits !== undefined && privBits < options.minModulusLength) ||
      (pubBits !== undefined && pubBits < options.minModulusLength)
    ) {
      throw new Error(
        `RSA key modulus too small: expected at least ${options.minModulusLength} bits.`,
      );
    }
  }

  const probe = Buffer.from("key-pair-check");
  const signature = sign(options.algorithm ?? null, probe, privateKey);
  const isValid = verify(options.algorithm ?? null, probe, publicKey, signature);

  if (!isValid) {
    throw new Error("Private and public keys do not form a matching pair.");
  }
}

export function readJwtKey(filename: JwtKeyFilename): string {
  return readKeyFile(filename);
}

export function readOTPEncryptionKey(filename: OtpKeyFilename): string {
  return readKeyFile(filename);
}

export function loadVerifiedJwtKeys(): { privateKey: string; publicKey: string } {
  const privatePem = readJwtKey("private.pem");
  const publicPem = readJwtKey("public.pem");

  const privateKey = createPrivateKey(privatePem);
  const publicKey = createPublicKey(publicPem);

  assertKeyPairMatches(privateKey, publicKey, {
    expectedType: "ec",
    algorithm: "sha256",
  });

  return { privateKey: privatePem, publicKey: publicPem };
}

export function loadVerifiedOTPEncryptionKeys(): {
  privateKey: string;
  publicKey: string;
} {
  const privatePem = readOTPEncryptionKey("otp-worker-private.pem");
  const publicPem = readOTPEncryptionKey("otp-api-public.pem");

  const privateKey = createPrivateKey(privatePem);
  const publicKey = createPublicKey(publicPem);

  assertKeyPairMatches(privateKey, publicKey, {
    expectedType: "rsa",
    algorithm: "sha256",
    minModulusLength: 3072,
  });

  return { privateKey: privatePem, publicKey: publicPem };
}
export const env = {
  ...parsed.data,
  JWT_SECRET: readJwtKey("private.pem"),
  JWT_PUBLIC_KEY: readJwtKey("public.pem"),
  OTP_ENCRYPTION_PRIVATE_KEY: readOTPEncryptionKey("otp-worker-private.pem"),
  OTP_ENCRYPTION_PUBLIC_KEY: readOTPEncryptionKey("otp-api-public.pem"),
};

export type Env = z.infer<typeof envSchema> & {
  JWT_SECRET: string;
  JWT_PUBLIC_KEY: string;
  OTP_ENCRYPTION_PRIVATE_KEY: string;
  OTP_ENCRYPTION_PUBLIC_KEY: string;
  OTP_ENCRYPTION_KEY_ID: string;
};
