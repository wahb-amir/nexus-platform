import { describe, expect, it } from "vitest";
import {
  decryptOtp,
  encryptOtp,
  type EncryptedOtp,
} from "@/utils/encryption.js";
import { testEnv } from "../../test-env.js";

describe("OTP encryption utilities", () => {
  describe("encryptOtp", () => {
    it("should encrypt and decrypt a valid OTP", () => {
      const otp = "123456";
      const encrypted = encryptOtp(otp);

      expect(encrypted).toEqual({
        algorithm: "RSA-OAEP-256",
        keyId: testEnv.OTP_ENCRYPTION_KEY_ID,
        ciphertext: expect.any(String),
      });
      expect(encrypted.ciphertext).not.toContain(otp);
      expect(decryptOtp(encrypted).toString("utf8")).toBe(otp);
    });

    it("should generate different ciphertext for repeated encryption", () => {
      const otp = "123456";

      expect(encryptOtp(otp).ciphertext).not.toBe(
        encryptOtp(otp).ciphertext,
      );
    });

    it.each(["12345", "1234567", "12a456", "", " 123456"])(
      "should reject invalid OTP format %j",
      (otp) => {
        expect(() => encryptOtp(otp)).toThrow("Invalid OTP format");
      },
    );
  });

  describe("decryptOtp", () => {
    it("should reject an unsupported encryption algorithm", () => {
      const encrypted: EncryptedOtp = {
        algorithm: "RSA-OAEP-256",
        keyId: testEnv.OTP_ENCRYPTION_KEY_ID,
        ciphertext: encryptOtp("123456").ciphertext,
      };

      expect(() =>
        decryptOtp({
          ...encrypted,
          algorithm: "RSA-OAEP-1",
        }),
      ).toThrow("Unsupported OTP encryption algorithm");
    });

    it("should reject an unknown encryption key", () => {
      const encrypted = encryptOtp("123456");

      expect(() =>
        decryptOtp({
          ...encrypted,
          keyId: "unknown-key",
        }),
      ).toThrow("Unknown OTP encryption key");
    });

    it("should reject tampered ciphertext", () => {
      const encrypted = encryptOtp("123456");
      const ciphertext = Buffer.from(encrypted.ciphertext, "base64");
      ciphertext[0] ^= 1;

      expect(() =>
        decryptOtp({
          ...encrypted,
          ciphertext: ciphertext.toString("base64"),
        }),
      ).toThrow();
    });
  });
});
