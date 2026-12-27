
import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "@/utils/password.js";

describe("Password utilities", () => {
  describe("hashPassword", () => {
    it("should generate a valid Argon2 hash", async () => {
      const password = "StrongPassword123!";

      const hash = await hashPassword(password);

      expect(hash).toBeTypeOf("string");
      expect(hash).not.toBe(password);
      expect(hash).toMatch(/^\$argon2id\$/);
    });

    it("should generate different hashes for the same password", async () => {
      const password = "StrongPassword123!";

      const hash1 = await hashPassword(password);
      const hash2 = await hashPassword(password);

      expect(hash1).not.toBe(hash2);
    });
  });

  describe("verifyPassword", () => {
    it("should return true for the correct password", async () => {
      const password = "StrongPassword123!";
      const hash = await hashPassword(password);

      await expect(
        verifyPassword(hash, password),
      ).resolves.toBe(true);
    });

    it("should return false for an incorrect password", async () => {
      const hash = await hashPassword("CorrectPassword123!");

      await expect(
        verifyPassword(hash, "WrongPassword123!"),
      ).resolves.toBe(false);
    });

    it("should return false for a malformed hash", async () => {
      await expect(
        verifyPassword("not-a-valid-hash", "password"),
      ).resolves.toBe(false);
    });

    it("should return false for an empty hash", async () => {
      await expect(
        verifyPassword("", "password"),
      ).resolves.toBe(false);
    });
  });
});
