import type { FieldDefinition } from "@/lib/validation/compile-schema.js";

type EmailTemplateFieldDefinition = FieldDefinition extends infer Field
  ? Field extends { name: string }
    ? Omit<Field, "name"> & { label?: string }
    : never
  : never;

export type EmailTemplateSchema = Record<
  string,
  EmailTemplateFieldDefinition
>;

export type EmailJobStatus = "pending" | "processing" | "sent" | "failed";

export type EmailErrorCode =
  | "TEMPLATE_NOT_FOUND"
  | "TEMPLATE_RENDER_FAILED"
  | "INVALID_RECIPIENT"
  | "PROVIDER_RATE_LIMITED"
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_REJECTED"
  | "PROVIDER_AUTH_FAILED"
  | "MAX_ATTEMPTS_EXCEEDED"
  | "UNKNOWN";

export interface EnqueueEmailInput {
  type: string;
  recipient: string;
  templateName: string;
  templateVersion?: number;
  payload?: Record<string, unknown>;
  idempotencyKey: string;
  maxAttempts?: number;
}

export interface EmailJob {
  id: string;
  type: string;
  recipient: string;
  template_id: string;
  payload: Record<string, unknown>;
  status: EmailJobStatus;
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  worker_id: string | null;
  locked_until: Date | null;
  provider_message_id: string | null;
  error_code: EmailErrorCode | null;
  last_error: string | null;
  created_at: Date;
}

export interface ClaimedEmailJob extends EmailJob {
  template_name: string;
  template_version: number;
  subject: string;
  html_content: string;
  text_content: string | null;
  schema: EmailTemplateSchema;
}

export interface EmailJobResult {
  id: string;
  status: EmailJobStatus;
  error_code: EmailErrorCode | null;
}
