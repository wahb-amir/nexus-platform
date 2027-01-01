import type { Pool, PoolClient } from "pg";
import {
  EnqueueEmailInput,
  EmailJob,
  EmailErrorCode,
  EmailJobResult,
  ClaimedEmailJob,
} from "@/types/email.js";

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LEASE_SECONDS = 60;

export function createEmailJobsRepository(pool: Pool) {
  async function enqueueEmailJob(
    input: EnqueueEmailInput,
    client?: PoolClient,
  ): Promise<EmailJob> {
    const {
      type,
      recipient,
      templateName,
      templateVersion = null,
      payload = {},
      idempotencyKey,
      maxAttempts = DEFAULT_MAX_ATTEMPTS,
    } = input;

    const { rows } = await (client ?? pool).query<EmailJob>(
      `
      WITH tpl AS (
        SELECT id
        FROM email_templates
        WHERE name = $3
          AND is_active = true
          AND ($4::integer IS NULL OR version = $4::integer)
        ORDER BY version DESC
        LIMIT 1
      )
      INSERT INTO email_jobs (
        type,
        recipient,
        template_id,
        payload,
        idempotency_key,
        max_attempts
      )
      SELECT
        $1,
        $2,
        tpl.id,
        $5,
        $6,
        $7
      FROM tpl

      ON CONFLICT (idempotency_key)
      DO UPDATE SET
        idempotency_key = EXCLUDED.idempotency_key

      RETURNING *;
      `,
      [
        type,
        recipient,
        templateName,
        templateVersion,
        JSON.stringify(payload),
        idempotencyKey,
        maxAttempts,
      ],
    );

    if (!rows[0]) {
      throw new Error(
        `Active email template not found: "${templateName}"${
          templateVersion !== null ? ` (v${templateVersion})` : ""
        }`,
      );
    }

    return rows[0];
  }

  async function claimNextEmailJob(
    workerId: string,
    leaseSeconds = DEFAULT_LEASE_SECONDS,
  ): Promise<ClaimedEmailJob | null> {
    const client: PoolClient = await pool.connect();

    try {
      await client.query("BEGIN");

      // Permanently fail jobs that exhausted their attempts
      // while their previous worker was processing them.
      await client.query(
        `
      UPDATE email_jobs
      SET
        status = 'failed'::email_job_status,
        error_code = 'MAX_ATTEMPTS_EXCEEDED'::email_error_code,
        failure_type = 'permanent'::email_failure_type,
        last_error = 'Maximum delivery attempts exceeded',
        failed_at = NOW(),
        updated_at = NOW(),
        worker_id = NULL,
        locked_until = NULL
      WHERE attempts >= max_attempts
        AND (
          status = 'pending'::email_job_status
          OR (
            status = 'processing'::email_job_status
            AND locked_until <= NOW()
          )
        );
      `,
      );

      // Atomically claim one available job.
      const { rows } = await client.query<ClaimedEmailJob>(
        `
      WITH candidate AS (
        SELECT id
        FROM email_jobs
        WHERE
          (
            status = 'pending'::email_job_status
            AND next_attempt_at <= NOW()
          )
          OR
          (
            status = 'processing'::email_job_status
            AND locked_until <= NOW()
          )
        ORDER BY next_attempt_at ASC, created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      ),
      claimed AS (
        UPDATE email_jobs j
        SET
          status = 'processing'::email_job_status,
          worker_id = $1,
          locked_until = NOW() + ($2 * INTERVAL '1 second'),
          attempts = attempts + 1,
          updated_at = NOW()
        FROM candidate c
        WHERE j.id = c.id
        RETURNING j.*
      )
      SELECT
        c.*,
        t.name AS template_name,
        t.version AS template_version,
        t.subject,
        t.html_content,
        t.text_content,
        t.schema
      FROM claimed c
      JOIN email_templates t
        ON t.id = c.template_id;
      `,
        [workerId, leaseSeconds],
      );

      await client.query("COMMIT");

      return rows[0] ?? null;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function markEmailJobSent(
    jobId: string,
    workerId: string,
    providerMessageId: string,
  ): Promise<boolean> {
    const { rowCount } = await pool.query(
      `
      UPDATE email_jobs
      SET
        status = 'sent',
        provider_message_id = $3,
        sent_at = NOW(),
        updated_at = NOW(),
        worker_id = NULL,
        locked_until = NULL,
        error_code = NULL,
        failure_type = NULL,
        last_error = NULL
      WHERE id = $1
        AND status = 'processing'
        AND worker_id = $2
        AND locked_until > NOW();
      `,
      [jobId, workerId, providerMessageId],
    );

    return rowCount === 1;
  }

  async function retryEmailJob(
    jobId: string,
    workerId: string,
    errorCode: EmailErrorCode,
    errorMessage: string,
    delaySeconds: number,
  ): Promise<EmailJobResult | null> {
    const { rows } = await pool.query<EmailJobResult>(
      `
    UPDATE email_jobs
    SET
      status = (CASE
        WHEN attempts >= max_attempts THEN 'failed'
        ELSE 'pending'
      END)::email_job_status,

      error_code = (CASE
        WHEN attempts >= max_attempts
          THEN 'MAX_ATTEMPTS_EXCEEDED'
        ELSE $3::email_error_code
      END)::email_error_code,

      failure_type = (CASE
        WHEN attempts >= max_attempts THEN 'permanent'
        ELSE 'retryable'
      END)::email_failure_type,

      last_error = $4,

      next_attempt_at = CASE
        WHEN attempts >= max_attempts THEN next_attempt_at
        ELSE NOW() + ($5 * INTERVAL '1 second')
      END,

      failed_at = CASE
        WHEN attempts >= max_attempts THEN NOW()
        ELSE NULL
      END,

      updated_at = NOW(),
      worker_id = NULL,
      locked_until = NULL

    WHERE id = $1
      AND status = 'processing'::email_job_status
      AND worker_id = $2
      AND locked_until > NOW()

    RETURNING id, status, error_code;
    `,
      [jobId, workerId, errorCode, errorMessage, delaySeconds],
    );

    return rows[0] ?? null;
  }
  async function failEmailJob(
    jobId: string,
    workerId: string,
    errorCode: EmailErrorCode,
    errorMessage: string,
  ): Promise<boolean> {
    const { rowCount } = await pool.query(
      `
      UPDATE email_jobs
      SET
        status = 'failed',
        error_code = $3,
        failure_type = 'permanent',
        last_error = $4,
        failed_at = NOW(),
        updated_at = NOW(),
        worker_id = NULL,
        locked_until = NULL

      WHERE id = $1
        AND status = 'processing'
        AND worker_id = $2
        AND locked_until > NOW();
      `,
      [jobId, workerId, errorCode, errorMessage],
    );

    return rowCount === 1;
  }

  async function renewEmailJobLease(
    jobId: string,
    workerId: string,
    leaseSeconds = DEFAULT_LEASE_SECONDS,
  ): Promise<boolean> {
    const { rowCount } = await pool.query(
      `
      UPDATE email_jobs
      SET
        locked_until = NOW() + ($3 * INTERVAL '1 second'),
        updated_at = NOW()

      WHERE id = $1
        AND status = 'processing'
        AND worker_id = $2
        AND locked_until > NOW();
      `,
      [jobId, workerId, leaseSeconds],
    );

    return rowCount === 1;
  }

  return {
    enqueueEmailJob,
    claimNextEmailJob,
    markEmailJobSent,
    retryEmailJob,
    failEmailJob,
    renewEmailJobLease,
  };
}
