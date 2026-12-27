import { describe, expect, it } from "vitest";
import { compileValidationSchema } from "@/module/contact/validation/compile-schema.js";

describe("compiled form validation", () => {
  it("accepts valid field data and trims configured strings", () => {
    const validator = compileValidationSchema({
      fields: [
        { name: "name", type: "string", required: true, minLength: 2 },
        { name: "email", type: "email", required: true },
      ],
    });

    expect(
      validator.validate({ name: "  Ada  ", email: " ADA@EXAMPLE.COM " })
    ).toEqual({
      ok: true,
      data: { name: "Ada", email: "ada@example.com" },
    });
  });

  it("rejects missing required fields and unknown fields", () => {
    const validator = compileValidationSchema({
      fields: [{ name: "name", type: "string", required: true }],
    });

    expect(validator.validate({ extra: true })).toMatchObject({
      ok: false,
      errors: {
        name: expect.any(Array),
        _root: expect.any(Array),
      },
    });
  });
});
