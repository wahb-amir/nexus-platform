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

  it("applies string limits, trim settings, and patterns", () => {
    const validator = compileValidationSchema({
      fields: [
        {
          name: "code",
          type: "string",
          required: true,
          minLength: 3,
          maxLength: 5,
          pattern: "^[A-Z]+$",
        },
        { name: "notes", type: "textarea", trim: false },
      ],
    });

    expect(validator.validate({ code: "Abc", notes: "  keep spaces  " })).toMatchObject({
      ok: false,
      errors: { code: expect.any(Array) },
    });
    expect(validator.validate({ code: "AB", notes: "" }).ok).toBe(false);
    expect(validator.validate({ code: "ABCDEF", notes: "" }).ok).toBe(false);
    expect(validator.validate({ code: " ABC ", notes: "  keep spaces  " })).toEqual({
      ok: true,
      data: { code: "ABC", notes: "  keep spaces  " },
    });
  });

  it("validates finite numeric fields and integer bounds", () => {
    const validator = compileValidationSchema({
      fields: [
        { name: "quantity", type: "digits", required: true, min: 1, max: 10, integer: true },
        { name: "ratio", type: "digits", required: true, min: 0 },
      ],
    });

    expect(validator.validate({ quantity: 1, ratio: 0.25 }).ok).toBe(true);
    for (const quantity of [0, 11, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validator.validate({ quantity, ratio: 1 }).ok).toBe(false);
    }
  });

  it("normalizes and checks email, phone, URL, date, and datetime values", () => {
    const validator = compileValidationSchema({
      fields: [
        { name: "email", type: "email", required: true, maxLength: 100 },
        { name: "phone", type: "phone", required: true, maxLength: 20 },
        { name: "website", type: "url", required: true },
        { name: "date", type: "date", required: true, min: "2025-01-01", max: "2025-12-31" },
        { name: "time", type: "datetime", required: true, min: "2025-01-01T00:00:00Z" },
      ],
    });

    expect(
      validator.validate({
        email: " ADA@EXAMPLE.COM ",
        phone: " +1 (555) 123-4567 ",
        website: " https://example.com ",
        date: "2025-06-15",
        time: "2025-06-15T12:30:00Z",
      }),
    ).toMatchObject({
      ok: true,
      data: {
        email: "ada@example.com",
        phone: "+1 (555) 123-4567",
        website: "https://example.com",
      },
    });
    expect(
      validator.validate({
        email: "not-an-email",
        phone: "abc",
        website: "not-a-url",
        date: "2026-01-01",
        time: "invalid date",
      }).ok,
    ).toBe(false);
  });

  it("enforces consent, select, and multiselect rules", () => {
    const validator = compileValidationSchema({
      fields: [
        { name: "terms", type: "boolean", required: true, mustBeTrue: true },
        { name: "plan", type: "select", required: true, options: ["basic", "pro"] },
        {
          name: "features",
          type: "multiselect",
          required: true,
          options: ["chat", "reports", "exports"],
          minSelected: 1,
          maxSelected: 2,
        },
      ],
    });

    expect(
      validator.validate({ terms: true, plan: "pro", features: ["chat", "reports"] }).ok,
    ).toBe(true);
    for (const input of [
      { terms: false, plan: "pro", features: ["chat"] },
      { terms: true, plan: "enterprise", features: ["chat"] },
      { terms: true, plan: "pro", features: [] },
      { terms: true, plan: "pro", features: ["chat", "reports", "exports"] },
      { terms: true, plan: "pro", features: ["unknown"] },
    ]) {
      expect(validator.validate(input).ok).toBe(false);
    }
  });

  it("validates uploaded file metadata and leaves optional fields absent", () => {
    const validator = compileValidationSchema({
      fields: [
        {
          name: "attachment",
          type: "file",
          allowedMimeTypes: ["image/png"],
          maxSizeBytes: 1024,
        },
        { name: "comment", type: "string" },
      ],
    });

    expect(validator.validate({})).toEqual({ ok: true, data: {} });
    expect(
      validator.validate({
        attachment: {
          key: "upload-1",
          filename: "image.png",
          mimeType: "image/png",
          sizeBytes: 1024,
        },
      }).ok,
    ).toBe(true);
    for (const attachment of [
      { key: "", filename: "image.png", mimeType: "image/png", sizeBytes: 1 },
      { key: "upload-1", filename: "image.png", mimeType: "image/jpeg", sizeBytes: 1 },
      { key: "upload-1", filename: "image.png", mimeType: "image/png", sizeBytes: 0 },
      { key: "upload-1", filename: "image.png", mimeType: "image/png", sizeBytes: 1025 },
      { key: "upload-1", filename: "x".repeat(256), mimeType: "image/png", sizeBytes: 1 },
    ]) {
      expect(validator.validate({ attachment }).ok).toBe(false);
    }
  });

  it("reports all issues for an invalid root and rejects non-object input", () => {
    const validator = compileValidationSchema({
      fields: [
        { name: "first", type: "string", required: true },
        { name: "second", type: "email", required: true },
      ],
    });

    expect(validator.validate(null)).toMatchObject({
      ok: false,
      errors: { _root: expect.any(Array) },
    });
    expect(validator.validate({ first: 3, second: "bad" })).toMatchObject({
      ok: false,
      errors: {
        first: expect.any(Array),
        second: expect.any(Array),
      },
    });
  });
});
