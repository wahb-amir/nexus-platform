
import { Resend } from "resend";
import { env } from "@/config/env.js";
import type { EmailErrorCode } from "@/types/email.js";

const resend = new Resend(env.RESEND_API_KEY);
const defaultFrom = env.EMAIL_FROM;

interface SendEmailBaseOptions {
  to: string;
  subject: string;
  idempotencyKey?: string;
}

export type SendEmailOptions = SendEmailBaseOptions &
  (
    | { html: string; text?: string }
    | { html?: string; text: string }
  );

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly code: EmailErrorCode = "UNKNOWN",
    readonly retryable = true,
  ) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export async function sendEmail({
  to,
  subject,
  html,
  text,
  idempotencyKey,
}: SendEmailOptions): Promise<{ id: string }> {
  if (!to || !subject || (!html && !text)) {
    throw new Error("Missing required email fields");
  }

  let content: { html: string; text?: string } | { html?: string; text: string };
  if (html !== undefined && text !== undefined) {
    content = { html, text };
  } else if (html !== undefined) {
    content = { html };
  } else if (text !== undefined) {
    content = { text };
  } else {
    throw new Error("Missing required email fields");
  }

  const { data, error } = await resend.emails.send(
    {
      from: defaultFrom,
      to,
      subject,
      ...content,
    },
    idempotencyKey ? { idempotencyKey } : undefined,
  );

  if (error) {
    throw new EmailDeliveryError(error.message);
  }

  if (!data?.id) {
    throw new Error("Resend returned no message ID");
  }

  return {
    id: data.id,
  };
}
