import type { ClaimedEmailJob } from "@/types/email.js";
import type { createEmailJobsRepository } from "./index.js";
import { EmailDeliveryError, sendEmail } from "./resend.provider.js";

type EmailJobStore = ReturnType<typeof createEmailJobsRepository>;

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

export async function processEmailJob(
  job: ClaimedEmailJob,
  workerId: string,
  emailJobStore: EmailJobStore,
) {
  let result;

  try {
    const payload = getPayloadObject(job.payload);
    const subject = renderTemplate(job.subject, payload);
    const html =
      job.html_content !== null && job.html_content !== undefined
        ? renderTemplate(job.html_content, payload)
        : undefined;
    const text =
      job.text_content !== null && job.text_content !== undefined
        ? renderTemplate(job.text_content, payload)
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

    result = await sendEmail({
      to: job.recipient,
      subject,
      ...content,
      idempotencyKey: `email-job/${job.id}`,
    });
  } catch (error) {
    await handleEmailError(job, workerId, emailJobStore, error);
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
) {
  const deliveryError =
    error instanceof EmailDeliveryError
      ? error
      : new EmailDeliveryError(
          error instanceof Error ? error.message : String(error),
          "UNKNOWN",
          true,
        );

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
