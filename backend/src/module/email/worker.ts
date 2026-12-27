import { createEmailWorker } from "./email-worker.js";
import { pool } from "@/db.js";

const worker = createEmailWorker();

let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log("[Worker] Shutting down...");

  try {
    await worker.stop();
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error("[Worker] Shutdown failed:", error);
    process.exit(1);
  }
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

worker.start().catch(async (error: Error) => {
  console.error("[Worker] Fatal error:", error);
  await shutdown();
});
