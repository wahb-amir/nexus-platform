import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EmailDeliveryError,
  sendEmail,
} from "@/module/email/resend.provider.js";

describe("Resend email provider", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: "resend-message-1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends HTML, text, or both using the configured sender", async () => {
    const messages = [
      { html: "<p>Hello</p>" },
      { text: "Hello" },
      { html: "<p>Hello</p>", text: "Hello" },
    ] as const;

    for (const content of messages) {
      await expect(
        sendEmail({
          to: "recipient@example.test",
          subject: "Welcome",
          ...content,
        }),
      ).resolves.toEqual({ id: "resend-message-1" });

      const [url, request] = fetchMock.mock.lastCall!;
      expect(url).toBe("https://api.resend.com/emails");
      expect(request.method).toBe("POST");
      expect(request.headers.get("authorization")).toBe("Bearer re_test_key");
      expect(JSON.parse(request.body)).toEqual({
        from: "test@example.com",
        to: "recipient@example.test",
        subject: "Welcome",
        ...content,
      });
    }
  });

  it("forwards the job idempotency key to the provider", async () => {
    await sendEmail({
      to: "recipient@example.test",
      subject: "Welcome",
      text: "Hello",
      idempotencyKey: "email-job/job-1",
    });

    const [, request] = fetchMock.mock.lastCall!;
    expect(request.headers.get("idempotency-key")).toBe("email-job/job-1");
  });

  it.each([
    { to: "", subject: "subject", text: "body" },
    { to: "recipient@example.test", subject: "", text: "body" },
    { to: "recipient@example.test", subject: "subject", html: "" },
  ])("rejects incomplete or empty messages before making a request", async (input) => {
    await expect(sendEmail(input)).rejects.toThrow(
      "Missing required email fields",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces provider errors as retryable delivery errors", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: "provider unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      sendEmail({
        to: "recipient@example.test",
        subject: "Welcome",
        text: "Hello",
      }),
    ).rejects.toMatchObject({
      name: "EmailDeliveryError",
      message: "provider unavailable",
      code: "UNKNOWN",
      retryable: true,
    } satisfies Partial<EmailDeliveryError>);
  });

  it("rejects a successful provider response without a message ID", async () => {
    fetchMock.mockResolvedValue(
      new Response("{}", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      sendEmail({
        to: "recipient@example.test",
        subject: "Welcome",
        text: "Hello",
      }),
    ).rejects.toThrow("Resend returned no message ID");
  });
});
