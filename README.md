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

Build all workspace packages with `pnpm build`. The backend supports `PORT` and `HOST` environment variables.
