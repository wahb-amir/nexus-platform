import { describe, it, expect, vi } from "vitest";
import jwt from "jsonwebtoken";
import {
  signJwt,
  verifyJwt,
  generateOpaqueRefreshToken,
  hashToken,
  generateOTP,
} from "@/utils/token.js";

const validPayload = {
  sub: "550e8400-e29b-41d4-a716-446655440000",
};

describe("signJwt", () => {
  it("should generate a valid JWT", () => {
    const token = signJwt(validPayload);

    expect(typeof token).toBe("string");
    expect(token.split(".")).toHaveLength(3);
  });

  it("should reject an invalid UUID", () => {
    expect(() =>
      signJwt({ sub: "invalid-uuid" }),
    ).toThrow("Invalid JWT payload");
  });

  it("should include the correct issuer and audience", () => {
    const token = signJwt(validPayload);

    const decoded = jwt.decode(token) as jwt.JwtPayload;

    expect(decoded.iss).toBe("nexus-platform");
    expect(decoded.aud).toBe("nexus-platform");
  });

  it("should respect the provided expiration", () => {
    const token = signJwt(validPayload, "1h");

    const decoded = jwt.decode(token) as jwt.JwtPayload;

    expect(decoded.exp).toBeDefined();
    expect(decoded.exp! - decoded.iat!).toBe(3600);
  });
});

describe("verifyJwt", () => {
  it("should verify a valid JWT", () => {
    const token = signJwt(validPayload);

    const result = verifyJwt<typeof validPayload>(token);

    expect(result).not.toBeNull();
    expect(result?.sub).toBe(validPayload.sub);
  });

  it("should return null for an invalid token", () => {
    expect(verifyJwt("invalid-token")).toBeNull();
  });

  it("should return null for an expired token", () => {
    const token = jwt.sign(validPayload, "temporary-secret", {
      algorithm: "HS256",
      expiresIn: "-1s",
    });

    expect(verifyJwt(token)).toBeNull();
  });

  it("should reject a token signed with the wrong key", () => {
    const { privateKey } = require("node:crypto").generateKeyPairSync(
      "ec",
      { namedCurve: "P-256" },
    );

    const token = jwt.sign(validPayload, privateKey, {
      algorithm: "ES256",
    });

    expect(verifyJwt(token)).toBeNull();
  });
});

describe("generateOpaqueRefreshToken", () => {
  it("should generate a 64-character hexadecimal token", () => {
    const token = generateOpaqueRefreshToken();

    expect(token).toMatch(/^[a-f0-9]{64}$/);
  });

  it("should generate different tokens on subsequent calls", () => {
    const first = generateOpaqueRefreshToken();
    const second = generateOpaqueRefreshToken();

    expect(first).not.toBe(second);
  });
});

describe("hashToken", () => {
  it("should generate the correct SHA-256 hash", () => {
    const hash = hashToken("hello");

    expect(hash).toBe(
      "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
    );
  });

  it("should generate the same hash for the same input", () => {
    expect(hashToken("my-token")).toBe(hashToken("my-token"));
  });

  it("should generate different hashes for different inputs", () => {
    expect(hashToken("token-a")).not.toBe(hashToken("token-b"));
  });
});

describe("generateOTP", () => {
  it("should generate exactly 6 digits", () => {
    const otp = generateOTP();

    expect(otp).toMatch(/^\d{6}$/);
  });

  it("should generate values within the valid range", () => {
    for (let i = 0; i < 100; i++) {
      const otp = Number(generateOTP());

      expect(otp).toBeGreaterThanOrEqual(0);
      expect(otp).toBeLessThan(1_000_000);
    }
  });
});