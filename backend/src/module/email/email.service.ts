import type { ClaimedEmailJob } from "@/types/email.js";
import { decryptOtp } from "@/utils/encryption.js";
import type { createEmailJobsRepository } from "./index.js";
import { EmailDeliveryError, sendEmail } from "./resend.provider.js";
import type { FormSchemaDefinition } from "@/lib/validation/compile-schema.js";
import { compileValidationSchema } from "@/lib/validation/compile-schema.js";
type EmailJobStore = Pick<
  ReturnType<typeof createEmailJobsRepository>,
  "markEmailJobSent" | "retryEmailJob" | "failEmailJob"
>;
type EmailProcessingStage = "preparing" | "sending";

const RETRYABLE_NETWORK_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "ETIMEDOUT",
]);

function renderTemplate(
  template: string,
  payload: Record<string, unknown>,
): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, path: string) => {
    const value = path.split(".").reduce<unknown>((current, segment) => {
      if (
        current !== null &&
        typeof current === "object" &&
        segment in current
      ) {
        return (current as Record<string, unknown>)[segment];
      }
      return undefined;
    }, payload);

    return value === undefined || value === null ? "" : String(value);
  });
}

function getPayloadObject(payload: unknown): Record<string, unknown> {
  if (typeof payload === "string") {
    try {
      const parsed: unknown = JSON.parse(payload);
      return parsed !== null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  if (
    payload !== null &&
    typeof payload === "object" &&
    !Array.isArray(payload)
  ) {
    return payload as Record<string, unknown>;
  }

  return {};
}

function isEncryptedOtp(
  value: unknown,
): value is { algorithm: string; keyId: string; ciphertext: string } {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const encryptedOtp = value as Record<string, unknown>;
  return (
    typeof encryptedOtp.algorithm === "string" &&
    typeof encryptedOtp.keyId === "string" &&
    typeof encryptedOtp.ciphertext === "string"
  );
}

export async function processEmailJob(
  job: ClaimedEmailJob,
  workerId: string,
  emailJobStore: EmailJobStore,
) {
  let stage: EmailProcessingStage = "preparing";
  let result;

  try {
    const payload = getPayloadObject(job.payload);
    if (job.type === "account_activation") {
      const encryptedOtp = payload.otp;
      if (isEncryptedOtp(encryptedOtp)) {
        payload.otp = decryptOtp(encryptedOtp).toString("utf8");
      } else if (
        typeof encryptedOtp === "string" &&
        /^\d{6}$/.test(encryptedOtp)
      ) {
        // Drain activation jobs queued before OTP encryption was introduced.
        payload.otp = encryptedOtp;
      } else {
        throw new EmailDeliveryError(
          "Invalid OTP in account activation email",
          "TEMPLATE_RENDER_FAILED",
          false,
        );
      }
    }

    const schema: FormSchemaDefinition = {
      fields: Object.entries(job.schema).map(([name, definition]) => ({
        ...definition,
        name,
      })),
    };
    const validator = compileValidationSchema(schema);
    const validation = validator.validate(payload);

    if (!validation.ok) {
      throw new EmailDeliveryError(
        `Payload validation failed: ${JSON.stringify(validation.errors)}`,
        "TEMPLATE_RENDER_FAILED",
        false,
      );
    }

    const validatedPayload = validation.data;
    const subject = renderTemplate(job.subject, validatedPayload);
    const html =
      job.html_content !== null && job.html_content !== undefined
        ? renderTemplate(job.html_content, validatedPayload)
        : undefined;
    const text =
      job.text_content !== null && job.text_content !== undefined
        ? renderTemplate(job.text_content, validatedPayload)
        : undefined;
    const content =
      html !== undefined
        ? text !== undefined
          ? { html, text }
          : { html }
        : text !== undefined
          ? { text }
          : undefined;

    if (!content || (!html && !text)) {
      throw new EmailDeliveryError(
        `Template ${job.template_id} has neither html_content nor text_content`,
        "TEMPLATE_RENDER_FAILED",
        false,
      );
    }

    stage = "sending";
    result = await sendEmail({
      to: job.recipient,
      subject,
      ...content,
      idempotencyKey: `email-job/${job.id}`,
    });
  } catch (error) {
    await handleEmailError(job, workerId, emailJobStore, error, stage);
    return;
  }

  const updated = await emailJobStore.markEmailJobSent(
    job.id,
    workerId,
    result.id,
  );

  if (!updated) {
    console.error(
      `[EmailWorker] Could not mark sent; ownership lost: ${job.id}`,
    );
  }
}

async function handleEmailError(
  job: ClaimedEmailJob,
  workerId: string,
  emailJobStore: EmailJobStore,
  error: unknown,
  stage: EmailProcessingStage,
) {
  const deliveryError = getDeliveryError(error, stage);

  if (!deliveryError.retryable) {
    await emailJobStore.failEmailJob(
      job.id,
      workerId,
      deliveryError.code,
      deliveryError.message,
    );

    return;
  }

  const delay = Math.min(30 * 2 ** Math.max(job.attempts - 1, 0), 1800);

  await emailJobStore.retryEmailJob(
    job.id,
    workerId,
    deliveryError.code,
    deliveryError.message,
    delay,
  );
}

function getDeliveryError(
  error: unknown,
  stage: EmailProcessingStage,
): EmailDeliveryError {
  if (error instanceof EmailDeliveryError) {
    return error;
  }

  const message = formatErrorDetails(error);
  if (stage === "preparing") {
    return new EmailDeliveryError(message, "TEMPLATE_RENDER_FAILED", false);
  }

  const code = getSystemErrorCode(error);
  if (code && RETRYABLE_NETWORK_ERROR_CODES.has(code)) {
    return new EmailDeliveryError(
      message,
      "PROVIDER_UNAVAILABLE",
      true,
    );
  }

  return new EmailDeliveryError(message, "UNKNOWN", true);
}

function formatErrorDetails(error: unknown): string {
  if (error instanceof Error) {
    const code = getSystemErrorCode(error);
    return `${error.stack ?? `${error.name}: ${error.message}`}${
      code ? `\nSystem error code: ${code}` : ""
    }`;
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

function getSystemErrorCode(error: unknown): string | undefined {
  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return undefined;
}
