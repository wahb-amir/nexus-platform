import { randomUUID } from "node:crypto";
import { createEmailJobsRepository } from "./index.js";
import { processEmailJob } from "./email.service.js";
import { pool } from "@/db.js";
const POLL_INTERVAL = 3000;
const LEASE_SECONDS = 60;

export function createEmailWorker() {
  const workerId = randomUUID();

  let running = false;
  let loopPromise: Promise<void> | null = null;
  const emailJobs = createEmailJobsRepository(pool);

  async function processNextJob() {
    const job = await emailJobs.claimNextEmailJob(workerId, LEASE_SECONDS);
    if (!job) return false;

    await processEmailJob(job, workerId, emailJobs);

    return true;
  }

  async function run() {
    console.log(`[EmailWorker] Started: ${workerId} process_id=${process.pid}`);

    while (running) {
      try {
        const processed = await processNextJob();
        console.log(
          `[EmailWorker] Processed job: ${processed} workerId=${workerId}`,
        );
        if (!processed && running) {
          await sleep(POLL_INTERVAL);
        }
      } catch (error) {
        console.error("[EmailWorker] Error:", error);

        if (running) {
          await sleep(POLL_INTERVAL);
        }
      }
    }

    console.log(`[EmailWorker] Stopped: ${workerId}`);
  }

  function start() {
    if (loopPromise) return loopPromise;

    running = true;
    loopPromise = run();

    return loopPromise;
  }

  async function stop() {
    running = false;
    await loopPromise;
  }

  return { start, stop };
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}
