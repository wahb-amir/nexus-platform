import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { createEmailJobsRepository } from "@/module/email/index.js";
import { getTestPool } from "../helpers/database.js";

describe("email job repository concurrency", () => {
  let pool: Pool;
  let repository: ReturnType<typeof createEmailJobsRepository>;
  const templateIds: string[] = [];
  const idempotencyKeys: string[] = [];

  beforeAll(() => {
    const testPool = getTestPool();
    if (!testPool) {
      throw new Error("Test database is not initialized.");
    }
    pool = testPool;
    repository = createEmailJobsRepository(pool);
  });

  afterEach(async () => {
    if (idempotencyKeys.length > 0) {
      await pool.query(
        "DELETE FROM email_jobs WHERE idempotency_key = ANY($1::text[])",
        [idempotencyKeys],
      );
      idempotencyKeys.length = 0;
    }
    if (templateIds.length > 0) {
      await pool.query("DELETE FROM email_templates WHERE id = ANY($1::uuid[])", [
        templateIds,
      ]);
      templateIds.length = 0;
    }
  });

  async function createTemplate(): Promise<string> {
    const name = `email-worker-test-${randomUUID()}`;
    const result = await pool.query<{ id: string }>(
      `INSERT INTO email_templates (name, subject, text_content, schema)
       VALUES ($1, 'Test subject', 'Test body', '{}'::jsonb)
       RETURNING id`,
      [name],
    );
    const templateId = result.rows[0]!.id;
    templateIds.push(templateId);
    return name;
  }

  function makeInput(templateName: string, idempotencyKey: string) {
    idempotencyKeys.push(idempotencyKey);
    return {
      type: "test",
      recipient: "recipient@example.test",
      templateName,
      payload: { message: "hello" },
      idempotencyKey,
    };
  }

  it("deduplicates simultaneous enqueues with the same idempotency key", async () => {
    const templateName = await createTemplate();
    const key = `email-enqueue-${randomUUID()}`;
    const inputs = Array.from({ length: 8 }, () => makeInput(templateName, key));

    const jobs = await Promise.all(
      inputs.map((input) => repository.enqueueEmailJob(input)),
    );

    expect(new Set(jobs.map((job) => job.id)).size).toBe(1);
    expect(
      await pool.query(
        "SELECT id FROM email_jobs WHERE idempotency_key = $1",
        [key],
      ),
    ).toMatchObject({ rowCount: 1 });
  });

  it("claims a batch concurrently without assigning any job twice", async () => {
    const templateName = await createTemplate();
    const inputs = Array.from({ length: 8 }, (_, index) =>
      makeInput(templateName, `email-claim-${randomUUID()}-${index}`),
    );
    const enqueued = await Promise.all(
      inputs.map((input) => repository.enqueueEmailJob(input)),
    );

    const claims = await Promise.all(
      Array.from({ length: enqueued.length }, (_, index) =>
        repository.claimNextEmailJob(`worker-${index}`),
      ),
    );
    const claimed = claims.filter((job) => job !== null);

    expect(claimed).toHaveLength(enqueued.length);
    expect(new Set(claimed.map((job) => job.id)).size).toBe(enqueued.length);
    expect(claimed.map((job) => job.status)).toEqual(
      expect.arrayContaining(Array(enqueued.length).fill("processing")),
    );
    expect(await repository.claimNextEmailJob("extra-worker")).toBeNull();
  });

  it("reclaims an expired lease once when multiple workers race", async () => {
    const templateName = await createTemplate();
    const key = `email-reclaim-${randomUUID()}`;
    const enqueued = await repository.enqueueEmailJob(
      makeInput(templateName, key),
    );
    const firstClaim = await repository.claimNextEmailJob("initial-worker", 60);
    expect(firstClaim?.id).toBe(enqueued.id);

    await pool.query(
      "UPDATE email_jobs SET locked_until = NOW() - INTERVAL '1 second' WHERE id = $1",
      [enqueued.id],
    );
    const competingClaims = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        repository.claimNextEmailJob(`reclaim-worker-${index}`),
      ),
    );
    const reclaimed = competingClaims.filter((job) => job !== null);
    const persisted = await pool.query<{
      attempts: number;
      worker_id: string | null;
      status: string;
    }>(
      "SELECT attempts, worker_id, status FROM email_jobs WHERE id = $1",
      [enqueued.id],
    );

    expect(reclaimed).toHaveLength(1);
    expect(reclaimed[0]?.id).toBe(enqueued.id);
    expect(persisted.rows[0]).toMatchObject({
      attempts: 2,
      status: "processing",
      worker_id: expect.stringMatching(/^reclaim-worker-\d+$/),
    });
  });

  it("only lets the lease owner renew or complete a claimed job", async () => {
    const templateName = await createTemplate();
    const sentKey = `email-sent-${randomUUID()}`;
    const failedKey = `email-failed-${randomUUID()}`;
    const [sentJob, failedJob] = await Promise.all([
      repository.enqueueEmailJob(makeInput(templateName, sentKey)),
      repository.enqueueEmailJob(makeInput(templateName, failedKey)),
    ]);
    const [sentClaim, failedClaim] = await Promise.all([
      repository.claimNextEmailJob("owner-worker"),
      repository.claimNextEmailJob("owner-worker"),
    ]);
    expect(new Set([sentClaim?.id, failedClaim?.id])).toEqual(
      new Set([sentJob.id, failedJob.id]),
    );

    expect(
      await repository.renewEmailJobLease(sentJob.id, "different-worker"),
    ).toBe(false);
    expect(await repository.renewEmailJobLease(sentJob.id, "owner-worker")).toBe(
      true,
    );
    expect(
      await repository.markEmailJobSent(
        sentJob.id,
        "different-worker",
        "provider-message",
      ),
    ).toBe(false);
    expect(
      await repository.markEmailJobSent(
        sentJob.id,
        "owner-worker",
        "provider-message",
      ),
    ).toBe(true);

    expect(
      await repository.failEmailJob(
        failedJob.id,
        "owner-worker",
        "PROVIDER_REJECTED",
        "recipient rejected",
      ),
    ).toBe(true);
    expect(
      await repository.renewEmailJobLease(failedJob.id, "owner-worker"),
    ).toBe(false);

    const result = await pool.query<{
      id: string;
      status: string;
      provider_message_id: string | null;
      error_code: string | null;
      failure_type: string | null;
      worker_id: string | null;
      locked_until: Date | null;
    }>(
      `SELECT id, status, provider_message_id, error_code, failure_type,
              worker_id, locked_until
       FROM email_jobs
       WHERE id = ANY($1::uuid[])`,
      [[sentJob.id, failedJob.id]],
    );
    expect(result.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: sentJob.id,
          status: "sent",
          provider_message_id: "provider-message",
          error_code: null,
          worker_id: null,
          locked_until: null,
        }),
        expect.objectContaining({
          id: failedJob.id,
          status: "failed",
          error_code: "PROVIDER_REJECTED",
          failure_type: "permanent",
          worker_id: null,
          locked_until: null,
        }),
      ]),
    );
  });

  it("retries before the attempt limit and permanently fails at the limit", async () => {
    const templateName = await createTemplate();
    const key = `email-retry-${randomUUID()}`;
    const job = await repository.enqueueEmailJob({
      ...makeInput(templateName, key),
      maxAttempts: 2,
    });

    const firstClaim = await repository.claimNextEmailJob("retry-worker");
    expect(firstClaim?.id).toBe(job.id);
    await expect(
      repository.retryEmailJob(
        job.id,
        "retry-worker",
        "PROVIDER_UNAVAILABLE",
        "temporary outage",
        0,
      ),
    ).resolves.toMatchObject({
      status: "pending",
      error_code: "PROVIDER_UNAVAILABLE",
    });

    const secondClaim = await repository.claimNextEmailJob("retry-worker");
    expect(secondClaim).toMatchObject({ id: job.id, attempts: 2 });
    await expect(
      repository.retryEmailJob(
        job.id,
        "retry-worker",
        "PROVIDER_UNAVAILABLE",
        "still unavailable",
        0,
      ),
    ).resolves.toMatchObject({
      status: "failed",
      error_code: "MAX_ATTEMPTS_EXCEEDED",
    });

    const persisted = await pool.query<{
      attempts: number;
      status: string;
      error_code: string;
      failure_type: string;
      worker_id: string | null;
      failed_at: Date | null;
    }>(
      `SELECT attempts, status, error_code, failure_type, worker_id, failed_at
       FROM email_jobs
       WHERE id = $1`,
      [job.id],
    );
    expect(persisted.rows[0]).toMatchObject({
      attempts: 2,
      status: "failed",
      error_code: "MAX_ATTEMPTS_EXCEEDED",
      failure_type: "permanent",
      worker_id: null,
      failed_at: expect.any(Date),
    });
  });
});
