import { z } from "zod";

// 1. Types for the raw schema stored in Postgres (jsonb)
type BaseField = {
  name: string;
  required?: boolean;
};

type NonEmptyOptions = [string, ...string[]];

export type FieldDefinition =
  | (BaseField & {
      type: "string" | "textarea";
      minLength?: number;
      maxLength?: number;
      trim?: boolean;
      pattern?: string; // Optional regex string (e.g. postal code, order ID)
    })
  | (BaseField & {
      type: "digits";
      min?: number;
      max?: number;
      integer?: boolean;
    })
  | (BaseField & { type: "email"; maxLength?: number })
  | (BaseField & { type: "phone"; maxLength?: number })
  | (BaseField & { type: "url"; maxLength?: number })
  | (BaseField & { type: "date"; min?: string; max?: string })
  | (BaseField & { type: "datetime"; min?: string; max?: string })
  | (BaseField & {
      type: "boolean";
      mustBeTrue?: boolean; // Useful for privacy/terms consent checkboxes
    })
  | (BaseField & { type: "select"; options: NonEmptyOptions })
  | (BaseField & {
      type: "multiselect";
      options: NonEmptyOptions;
      minSelected?: number;
      maxSelected?: number;
    })
  | (BaseField & {
      type: "file"; // Validates metadata for a pre-uploaded attachment
      allowedMimeTypes?: string[];
      maxSizeBytes?: number;
    });

export type FormSchemaDefinition = {
  fields: FieldDefinition[];
};

// 2. Output type of validation (independent of Zod)
export type ValidationResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; errors: Record<string, string[]> };

// 3. What gets stored inside your LRU cache
export interface CompiledValidator {
  validate: (input: unknown) => ValidationResult;
}

const PHONE_RE = /^\+?[0-9\s\-().]{7,20}$/;

// 4. Turns a single field definition into a Zod rule
function buildFieldRule(field: FieldDefinition): z.ZodType {
  let rule: z.ZodType;

  switch (field.type) {
    case "string":
    case "textarea": {
      let s = z.string();
      if (field.trim !== false) s = s.trim();
      if (field.minLength !== undefined) s = s.min(field.minLength);
      if (field.maxLength !== undefined) s = s.max(field.maxLength);
      if (field.pattern !== undefined) {
        s = s.regex(new RegExp(field.pattern), "Invalid format");
      }
      rule = s;
      break;
    }

    case "digits": {
      let n = z.number().finite();
      if (field.integer) n = n.int();
      if (field.min !== undefined) n = n.min(field.min);
      if (field.max !== undefined) n = n.max(field.max);
      rule = n;
      break;
    }

    case "email": {
      let e = z.string().trim().toLowerCase().email();
      if (field.maxLength !== undefined) e = e.max(field.maxLength);
      rule = e;
      break;
    }

    case "phone": {
      let p = z.string().trim().regex(PHONE_RE, "Invalid phone number");
      if (field.maxLength !== undefined) p = p.max(field.maxLength);
      rule = p;
      break;
    }

    case "url": {
      let u = z.string().trim().url();
      if (field.maxLength !== undefined) u = u.max(field.maxLength);
      rule = u;
      break;
    }

    case "date":
    case "datetime": {
      let d = z.coerce.date();
      if (field.min !== undefined) d = d.min(new Date(field.min));
      if (field.max !== undefined) d = d.max(new Date(field.max));
      rule = d;
      break;
    }

    case "boolean": {
      const b = z.boolean();
      rule = field.mustBeTrue
        ? b.refine((val) => val === true, "Must be accepted")
        : b;
      break;
    }

    case "select": {
      rule = z.enum(field.options);
      break;
    }

    case "multiselect": {
      let arr = z.array(z.enum(field.options));
      if (field.minSelected !== undefined) arr = arr.min(field.minSelected);
      if (field.maxSelected !== undefined) arr = arr.max(field.maxSelected);
      rule = arr;
      break;
    }

    case "file": {
      const mimeSchema = field.allowedMimeTypes?.length
        ? z
            .string()
            .refine(
              (mime) => field.allowedMimeTypes!.includes(mime),
              "Unsupported file type",
            )
        : z.string().min(1);

      const sizeSchema =
        field.maxSizeBytes !== undefined
          ? z.number().int().positive().max(field.maxSizeBytes)
          : z.number().int().positive();

      rule = z.object({
        key: z.string().min(1), // Storage key/ID from your upload step
        filename: z.string().min(1).max(255),
        mimeType: mimeSchema,
        sizeBytes: sizeSchema,
      });
      break;
    }
  }

  return field.required ? rule : rule.optional();
}

export function compileValidationSchema(
  definition: FormSchemaDefinition,
): CompiledValidator {
  const shape: Record<string, z.ZodType> = {};

  for (const field of definition.fields) {
    shape[field.name] = buildFieldRule(field);
  }

  const schema = z.object(shape).strict();

  return {
    validate(input: unknown): ValidationResult {
      const result = schema.safeParse(input);

      if (result.success) {
        return { ok: true, data: result.data };
      }

      const errors: Record<string, string[]> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join(".") || "_root";
        (errors[key] ??= []).push(issue.message);
      }

      return { ok: false, errors };
    },
  };
}
