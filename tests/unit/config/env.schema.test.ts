import { describe, expect, it } from "vitest";
import { envSchema } from "@/config/env.schema.js";

const requiredEnvironment = {
  EMAIL_FROM: "noreply@example.test",
  RESEND_API_KEY: "test-key",
  APP_URL: "https://example.test",
  OTP_ENCRYPTION_KEY_ID: "otp-key-1",
};

describe("backend environment schema", () => {
  it("applies development defaults and trims the OTP key ID", () => {
    const result = envSchema.parse({
      ...requiredEnvironment,
      OTP_ENCRYPTION_KEY_ID: "  otp-key-1  ",
    });

    expect(result).toMatchObject({
      NODE_ENV: "development",
      PORT: 4000,
      HOST: "0.0.0.0",
      DATABASE_URL:
        "postgres://postgres:password@localhost:5432/nexus?schema=public",
      OTP_ENCRYPTION_KEY_ID: "otp-key-1",
    });
  });

  it.each([
    ["unsupported environment", { NODE_ENV: "staging" }],
    ["port below the valid range", { PORT: 0 }],
    ["port above the valid range", { PORT: 65536 }],
    ["fractional port", { PORT: 4000.5 }],
    ["invalid database URL", { DATABASE_URL: "not-a-url" }],
    ["invalid application URL", { APP_URL: "not-a-url" }],
    ["empty provider key", { RESEND_API_KEY: "" }],
    ["blank encryption key ID", { OTP_ENCRYPTION_KEY_ID: "   " }],
  ])("rejects %s", (_description, overrides) => {
    expect(
      envSchema.safeParse({ ...requiredEnvironment, ...overrides }).success,
    ).toBe(false);
  });

  it("coerces valid numeric ports and accepts the boundary values", () => {
    for (const port of ["1", "65535"]) {
      expect(
        envSchema.parse({ ...requiredEnvironment, PORT: port }).PORT,
      ).toBe(Number(port));
    }
  });
});
