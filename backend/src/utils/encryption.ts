import {
  constants,
  publicEncrypt,
    privateDecrypt
} from "node:crypto";
import { env } from "@/config/env.js";

const OAEP_LABEL = Buffer.from("nexus:otp:v1");

export interface EncryptedOtp {
  algorithm: "RSA-OAEP-256";
  keyId: string;
  ciphertext: string;
}

export function encryptOtp(otp: string): EncryptedOtp {
  if (!/^\d{6}$/.test(otp)) {
    throw new Error("Invalid OTP format");
  }

  const encrypted = publicEncrypt(
    {
      key: env.OTP_ENCRYPTION_PUBLIC_KEY,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
      oaepLabel: OAEP_LABEL,
    },
    Buffer.from(otp, "utf8"),
  );

  return {
    algorithm: "RSA-OAEP-256",
    keyId: env.OTP_ENCRYPTION_KEY_ID,
    ciphertext: encrypted.toString("base64"),
  };
}

export function decryptOtp(
  encrypted: {
    algorithm: string;
    keyId: string;
    ciphertext: string;
  },
): Buffer {
  if (encrypted.algorithm !== "RSA-OAEP-256") {
    throw new Error("Unsupported OTP encryption algorithm");
  }

  if (encrypted.keyId !== env.OTP_ENCRYPTION_KEY_ID) {
    throw new Error("Unknown OTP encryption key");
  }

  return privateDecrypt(
    {
      key: env.OTP_ENCRYPTION_PRIVATE_KEY,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
      oaepLabel: OAEP_LABEL,
    },
    Buffer.from(encrypted.ciphertext, "base64"),
  );
}
