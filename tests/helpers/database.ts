import { readdir, readFile } from "node:fs/promises";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { hashPassword } from "@/utils/password.js";

type StartedPostgreSqlContainer = Awaited<
  ReturnType<PostgreSqlContainer["start"]>
>;

export const TEST_ACCOUNTS = {
  verified: {
    username: "verified_test",
    email: "verified@example.test",
    password: "TestPassword123!",
    status: "verified",
  },
  unverified: {
    username: "unverified_test",
    email: "unverified@example.test",
    password: "TestPassword123!",
    status: "unverified",
  },
  banned: {
    username: "banned_test",
    email: "banned@example.test",
    password: "TestPassword123!",
    status: "banned",
  },
  registerNew: {
    username: "register_new_test",
    email: "register_new@example.test",
    password: "TestPassword123!",
    status: "unverified",
    seed: false,
  },
} as const;

let container: StartedPostgreSqlContainer | undefined;
let pool: Pool | undefined;

export async function startTestDatabase(): Promise<Pool> {
  const start = performance.now();
  container = await withProgress(
    "Starting PostgreSQL container (pulling image if needed)",
    () =>
      new PostgreSqlContainer("postgres:16-alpine")
        .withDatabase("nexus_test")
        .withUsername("test")
        .withPassword("test")
        .start(),
  );

  const connectionString = container.getConnectionUri();

  pool = new Pool({
    connectionString,
    max: 10,
  });

  await runMigrations(pool);
  await seedTestAccounts(pool);
  const end = performance.now();
  console.log(`Test database started in ${(end - start).toFixed(2)} ms`);
  return pool;
}

export function connectTestDatabase(connectionString: string): Pool {
  pool = new Pool({
    connectionString,
    max: 10,
  });
  return pool;
}

export async function stopTestDatabase(): Promise<void> {
  await pool?.end();
  const activeContainer = container;
  if (activeContainer) {
    await withProgress("Stopping PostgreSQL container", () => activeContainer.stop());
  }
  pool = undefined;
  container = undefined;
}

export function getTestPool(): Pool | undefined {
   if(!pool) {
    throw new Error("Test database is not initialized.");
   }
  return pool;
}

async function runMigrations(pool: Pool): Promise<void> {
  const migrationsDirectory = new URL("../../backend/migrations/", import.meta.url);
  const migrations = (await readdir(migrationsDirectory))
    .filter((filename) => filename.endsWith(".sql"))
    .sort();

  for (const [index, migration] of migrations.entries()) {
    await withProgress(
      `Applying migration ${index + 1}/${migrations.length}: ${migration}`,
      async () => {
        const sql = await readFile(new URL(migration, migrationsDirectory), "utf8");
        await pool.query(sql);
      },
    );
  }

}

async function seedTestAccounts(pool: Pool): Promise<void> {
  const accounts = Object.values(TEST_ACCOUNTS).filter(
    (account) => !("seed" in account) || account.seed,
  );

  await withProgress(`Seeding ${accounts.length} test accounts`, async () => {
    for (const account of accounts) {
      await pool.query(
        `INSERT INTO users (username, email, password_hash, status)
         VALUES ($1, $2, $3, $4)`,
        [
          account.username,
          account.email,
          await hashPassword(account.password),
          account.status,
        ],
      );
    }
  });
}

async function withProgress<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (!process.stderr.isTTY) {
    return work();
  }

  const frames = ["|", "/", "-", "\\"];
  let frame = 0;
  const timer = setInterval(() => {
    process.stderr.write(`\r${frames[frame++ % frames.length]} ${label}`);
  }, 100);

  try {
    const result = await work();
    process.stderr.write(`\r[done] ${label}\n`);
    return result;
  } catch (error) {
    process.stderr.write(`\r[failed] ${label}\n`);
    throw error;
  } finally {
    clearInterval(timer);
  }
}

