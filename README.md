# Nexus Platform

Modular internal operations platform for Butt Networks, connecting products, centralizing business operations, and providing standardized integrations.

This repository is a pnpm workspace containing a Next.js frontend and a Fastify API.

## Requirements

- Node.js 20.9 or later
- pnpm 12.28.0

## Getting started

Install dependencies from the repository root:

```bash
pnpm install
```

Run both applications in development:

```bash
pnpm dev
```

The frontend is available at [http://localhost:3000](http://localhost:3000), and the backend listens on [http://localhost:4000](http://localhost:4000). The API health check is at `/health`.

Run one application:

```bash
pnpm dev:frontend
pnpm dev:backend
```

Build all workspace packages with `pnpm build`. The backend supports `PORT`, `HOST`, and an optional `DATABASE_URL` environment variable.

## Tests

Tests live in the root `tests` workspace package, keeping test tooling separate from the frontend and backend dependencies. After installing workspace dependencies with `pnpm install`, run tests from the repository root:

```bash
pnpm test                 # Run all test categories
pnpm test:unit            # Unit tests
pnpm test:integration     # Fastify app integration tests
pnpm test:e2e             # HTTP-level endpoint tests
```

Place test files under `tests/unit`, `tests/integration`, or `tests/e2e`. Vitest config and shared setup are in `tests/`; environment settings are mocked there, and `@/` resolves to `backend/src`. HTTP checks use Fastify's built-in `app.inject()`, so they don't need to start a separate server.

## PostgreSQL

Set `DATABASE_URL` in `backend/.env` to your PostgreSQL connection string:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DATABASE
```

The shared PostgreSQL connection pool is exported from `backend/src/db.ts`. Import it in a backend route and use parameterized queries:

```ts
import { pool } from "../db.js";

const { rows } = await pool.query(
  "SELECT id, name, email FROM users WHERE id = $1",
  [userId]
);
```

Replace the table and columns with your schema. The pool connects on the first query, so the backend can start without `DATABASE_URL` until a route uses the database.
