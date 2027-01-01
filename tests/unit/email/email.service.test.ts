import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimedEmailJob } from "@/types/email.js";
import { encryptOtp } from "@/utils/encryption.js";
import { processEmailJob } from "@/module/email/email.service.js";
import type { createEmailJobsRepository } from "@/module/email/index.js";
import { EmailDeliveryError } from "@/module/email/resend.provider.js";

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
}));

vi.mock("@/module/email/resend.provider.js", () => ({
  EmailDeliveryError: class EmailDeliveryError extends Error {
    constructor(
      message: string,
      readonly code = "UNKNOWN",
      readonly retryable = true,
    ) {
      super(message);
      this.name = "EmailDeliveryError";
    }
  },
  sendEmail: mocks.sendEmail,
}));

type EmailJobStore = Pick<
  ReturnType<typeof createEmailJobsRepository>,
  "markEmailJobSent" | "retryEmailJob" | "failEmailJob"
>;

function makeJob(overrides: Partial<ClaimedEmailJob> = {}): ClaimedEmailJob {
  return {
    id: "job-1",
    type: "notification",
    recipient: "recipient@example.test",
    template_id: "template-1",
    payload: { user_name: "Ada" },
    status: "processing",
    attempts: 1,
    max_attempts: 5,
    next_attempt_at: new Date(),
    worker_id: "worker-1",
    locked_until: new Date(Date.now() + 60_000),
    provider_message_id: null,
    error_code: null,
    last_error: null,
    created_at: new Date(),
    template_name: "test",
    template_version: 1,
    subject: "Hello {{ user_name }}",
    html_content: "<p>{{user_name}} {{missing.value}}</p>",
    text_content: "Hi {{user_name}}",
    schema: {
      user_name: { type: "string", required: true },
    },
    ...overrides,
  };
}

function makeStore() {
  return {
    markEmailJobSent: vi.fn<EmailJobStore["markEmailJobSent"]>(async () => true),
    retryEmailJob: vi.fn<EmailJobStore["retryEmailJob"]>(async () => null),
    failEmailJob: vi.fn<EmailJobStore["failEmailJob"]>(async () => true),
  };
}

describe("processEmailJob", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sendEmail.mockResolvedValue({ id: "provider-message-1" });
  });

  it("renders template values, removes missing values, and marks success", async () => {
    const store = makeStore();
    const job = makeJob();

    await processEmailJob(job, "worker-1", store);

    expect(mocks.sendEmail).toHaveBeenCalledWith({
      to: job.recipient,
      subject: "Hello Ada",
      html: "<p>Ada </p>",
      text: "Hi Ada",
      idempotencyKey: "email-job/job-1",
    });
    expect(store.markEmailJobSent).toHaveBeenCalledWith(
      job.id,
      "worker-1",
      "provider-message-1",
    );
    expect(store.retryEmailJob).not.toHaveBeenCalled();
    expect(store.failEmailJob).not.toHaveBeenCalled();
  });

  it("decrypts new OTP payloads and still accepts queued legacy OTP strings", async () => {
    const encryptedOtp = encryptOtp("012345");
    const encryptedStore = makeStore();
    await processEmailJob(
      makeJob({
        type: "account_activation",
        payload: { otp: encryptedOtp },
        schema: {
          otp: { type: "string", required: true, pattern: "^\\d{6}$" },
        },
        subject: "Your code is {{otp}}",
        html_content: "",
        text_content: "Your code is {{otp}}",
      }),
      "worker-1",
      encryptedStore,
    );
    expect(mocks.sendEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({ subject: "Your code is 012345", text: "Your code is 012345" }),
    );

    const legacyStore = makeStore();
    await processEmailJob(
      makeJob({
        id: "legacy-job",
        type: "account_activation",
        payload: { otp: "987654" },
        schema: {
          otp: { type: "string", required: true, pattern: "^\\d{6}$" },
        },
        subject: "Your code is {{otp}}",
        html_content: "",
        text_content: "Your code is {{otp}}",
      }),
      "worker-1",
      legacyStore,
    );
    expect(mocks.sendEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({ subject: "Your code is 987654" }),
    );
    expect(encryptedStore.markEmailJobSent).toHaveBeenCalledOnce();
    expect(legacyStore.markEmailJobSent).toHaveBeenCalledOnce();
  });

  it.each([
    ["missing OTP", {}],
    ["invalid OTP", { otp: "12345" }],
    ["array payload", { otp: ["123456"] }],
  ])("permanently fails activation jobs with %s", async (_label, payload) => {
    const store = makeStore();
    await processEmailJob(
      makeJob({ type: "account_activation", payload }),
      "worker-1",
      store,
    );

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(store.failEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "TEMPLATE_RENDER_FAILED",
      "Invalid OTP in account activation email",
    );
    expect(store.retryEmailJob).not.toHaveBeenCalled();
  });

  it("permanently fails payloads that violate the selected template schema before sending", async () => {
    const store = makeStore();
    const job = makeJob({
      payload: { invite_url: "not-a-url" },
      schema: {
        invite_url: { type: "url", required: true },
      },
    });

    await processEmailJob(job, "worker-1", store);

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(store.failEmailJob).toHaveBeenCalledWith(
      job.id,
      "worker-1",
      "TEMPLATE_RENDER_FAILED",
      expect.stringMatching(/Payload validation failed.*invite_url/),
    );
    expect(store.retryEmailJob).not.toHaveBeenCalled();
  });

  it("permanently fails templates that have no usable content", async () => {
    const store = makeStore();
    await processEmailJob(
      makeJob({ html_content: "", text_content: "" }),
      "worker-1",
      store,
    );

    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(store.failEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "TEMPLATE_RENDER_FAILED",
      "Template template-1 has neither html_content nor text_content",
    );
  });

  it("retries known network failures with capped exponential backoff", async () => {
    const store = makeStore();
    mocks.sendEmail.mockRejectedValue(
      Object.assign(new Error("connection timed out"), { code: "ETIMEDOUT" }),
    );

    await processEmailJob(makeJob({ attempts: 3 }), "worker-1", store);

    expect(store.retryEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "PROVIDER_UNAVAILABLE",
      expect.stringContaining("System error code: ETIMEDOUT"),
      120,
    );
    expect(store.failEmailJob).not.toHaveBeenCalled();

    store.retryEmailJob.mockClear();
    mocks.sendEmail.mockRejectedValue(new Error("provider failed"));
    await processEmailJob(makeJob({ attempts: 20 }), "worker-1", store);
    expect(store.retryEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "UNKNOWN",
      expect.any(String),
      1800,
    );
  });

  it("honors provider retryability and classifies preparation failures as permanent", async () => {
    const permanentStore = makeStore();
    mocks.sendEmail.mockRejectedValue(
      new EmailDeliveryError("recipient rejected", "PROVIDER_REJECTED", false),
    );
    await processEmailJob(makeJob(), "worker-1", permanentStore);
    expect(permanentStore.failEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "PROVIDER_REJECTED",
      "recipient rejected",
    );
    expect(permanentStore.retryEmailJob).not.toHaveBeenCalled();

    const preparationStore = makeStore();
    await processEmailJob(
      makeJob({
        type: "account_activation",
        payload: {
          otp: {
            algorithm: "RSA-OAEP-256",
            keyId: "test-otp-key",
            ciphertext: "not-valid-ciphertext",
          },
        },
      }),
      "worker-1",
      preparationStore,
    );
    expect(preparationStore.failEmailJob).toHaveBeenCalledWith(
      "job-1",
      "worker-1",
      "TEMPLATE_RENDER_FAILED",
      expect.any(String),
    );
    expect(mocks.sendEmail).toHaveBeenCalledOnce();
  });

  it("uses the same provider idempotency key for overlapping delivery attempts", async () => {
    const store = makeStore();
    let finishSending!: (result: { id: string }) => void;
    mocks.sendEmail.mockReturnValue(
      new Promise<{ id: string }>((resolve) => {
        finishSending = resolve;
      }),
    );

    const first = processEmailJob(makeJob(), "worker-1", store);
    const second = processEmailJob(makeJob(), "worker-2", store);
    expect(mocks.sendEmail).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ idempotencyKey: "email-job/job-1" }),
    );
    expect(mocks.sendEmail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ idempotencyKey: "email-job/job-1" }),
    );

    finishSending({ id: "provider-message-1" });
    await Promise.all([first, second]);
    expect(store.markEmailJobSent).toHaveBeenCalledTimes(2);
  });

  it("does not turn a lost lease into a delivery failure", async () => {
    const store = makeStore();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(store.markEmailJobSent).mockResolvedValue(false);

    await expect(processEmailJob(makeJob(), "worker-1", store)).resolves.toBeUndefined();
    expect(store.failEmailJob).not.toHaveBeenCalled();
    expect(store.retryEmailJob).not.toHaveBeenCalled();
  });
});
