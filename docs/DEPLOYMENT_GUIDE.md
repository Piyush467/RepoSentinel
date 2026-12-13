# RepoSentinel Deployment & Runtime Guide

## 1. Architecture Overview

RepoSentinel is a pnpm TypeScript monorepo containing three workspace packages backed by PostgreSQL 16, Redis 7, and Qdrant:

- **`client` (`@reposentinel/client`):** Next.js 16 (App Router, React 19, Tailwind CSS v4, TanStack Query, `@xyflow/react`) serving the web UI on port `3000`.
- **`server` (`@reposentinel/server`):** Express 5 + Prisma 6 + BullMQ backend API & asynchronous analysis workers on port `4000`:
  - `repository-ingestion` worker (ZIP & public GitHub archive extraction, bounded file discovery).
  - `code-intelligence` worker (`web-tree-sitter` WASM AST parsing, symbol & dependency resolution, Tarjan SCC cycle detection).
  - `security-analysis` worker (Semgrep OSS CLI wrapper, regex/entropy masked secret scanner, OSV.dev lockfile CVEs, AST quality metrics).
  - `rag-indexing` worker (AST-aware code chunker, local CPU `Xenova/all-MiniLM-L6-v2` 384-d embeddings, Qdrant upserts).
  - `code-review` worker (Part 7 Gemini/Ollama abstraction, grounded review findings, refactoring recommendations, non-applying unified patches, change impact analysis).
  - `github-pr-review` worker (GitHub OAuth/PKCE, GitHub App JWT, raw-body HMAC SHA-256 webhooks, diff-mapped PR review preview & explicit publishing).
- **`packages/shared` (`@reposentinel/shared`):** Shared TypeScript interfaces and Zod validation schemas compiled via `tsc` before building `server` or `client`.

---

## 2. Hardware & Runtime Requirements

- **Minimum Tested Machine:** Dell Latitude E7470, Intel Core i5 (6th Gen), 8 GB RAM, CPU-only Linux.
- **Software Requirements:** Node.js `>= 20.9.0`, `pnpm >= 9.0.0`, Docker & Docker Compose v2, optional `semgrep` CLI (`pipx install semgrep`).
- **Container Resource Budgets (`infrastructure/docker-compose.yml`):**
  - PostgreSQL 16 (`reposentinel-postgres`): `512 MB` memory limit, `max_connections=50`.
  - Redis 7 (`reposentinel-redis`): `192 MB` memory limit (`128 MB` maxmemory, `noeviction` policy for BullMQ).
  - Qdrant (`reposentinel-qdrant`): `512 MB` memory limit, telemetry disabled.
- **CPU / Memory Protections:**
  - All heavy background workers default to `concurrency = 1` (`CODE_INTELLIGENCE_WORKER_CONCURRENCY`, `SECURITY_ANALYSIS_WORKER_CONCURRENCY`, `RAG_WORKER_CONCURRENCY`, `CODE_REVIEW_WORKER_CONCURRENCY`, `GITHUB_PR_WORKER_CONCURRENCY`).
  - `LocalTransformersEmbeddingProvider` uses a singleton quantized (`q8`) CPU model (`Xenova/all-MiniLM-L6-v2`) with bounded batch size `8`.
  - `OLLAMA_ENABLED=false` by default to prevent memory contention on 8 GB RAM systems.

---

## 3. Environment Configuration

Copy `.env.example` to `.env` at the monorepo root and configure:

| Variable                                                                | Purpose                                                            | Production Requirement                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `DATABASE_URL`                                                          | PostgreSQL connection string                                       | Required                                                           |
| `REDIS_URL`                                                             | Redis URL for BullMQ queues/workers                                | Required                                                           |
| `QDRANT_URL`                                                            | Qdrant REST endpoint                                               | Required                                                           |
| `JWT_SECRET`                                                            | Cookie JWT signing secret (`>= 32` chars)                          | Must not use `replace-with-*` placeholder in `NODE_ENV=production` |
| `CLIENT_URL`                                                            | Allowed CORS origin & redirect base (`http://localhost:3000`)      | Set to exact production frontend origin                            |
| `GEMINI_API_KEY`                                                        | Google AI Studio key for Gemini (`gemini-3.5-flash-lite`)          | Server-side only; optional if Ollama is used                       |
| `GITHUB_TOKEN_ENCRYPTION_KEY`                                           | 32-byte hex/base64 AES-256-GCM key (`openssl rand -hex 32`)        | Required before using GitHub OAuth connections                     |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI` | GitHub App OAuth credentials                                       | Required for user OAuth linking                                    |
| `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`            | GitHub App installation JWT auth (`\n`-escaped PEM)                | Required for App installation token auth                           |
| `GITHUB_WEBHOOK_SECRET`                                                 | Random `>= 16`-char HMAC SHA-256 webhook verification secret       | Required for `POST /api/v1/github/webhooks`                        |
| `START_EMBEDDED_WORKER`                                                 | Run BullMQ workers inside Express (`true`) or standalone (`false`) | Use `false` in multi-replica production deployments                |

---

## 4. Production Build & Startup Procedure

```bash
# 1. Start backing infrastructure
pnpm docker:up
pnpm docker:ps

# 2. Apply Prisma migrations safely (never use migrate reset in production)
pnpm --filter @reposentinel/server exec node scripts/prisma-cli.mjs migrate deploy
pnpm db:generate

# 3. Build shared, backend, and production Next.js frontend
pnpm build

# 4. Option A: Run server with embedded BullMQ workers
NODE_ENV=production pnpm --filter @reposentinel/server start
NODE_ENV=production pnpm --filter @reposentinel/client start

# 4. Option B: Split API and dedicated worker process (recommended for production)
# Set START_EMBEDDED_WORKER=false in .env
NODE_ENV=production pnpm --filter @reposentinel/server start
NODE_ENV=production pnpm --filter @reposentinel/server start:worker
NODE_ENV=production pnpm --filter @reposentinel/client start
```

---

## 5. Production Readiness Checklist

- [ ] `NODE_ENV=production` with unique non-placeholder `JWT_SECRET` (`>= 48` random bytes).
- [ ] `COOKIE_SECURE=true` behind HTTPS reverse proxy (e.g., Nginx/Caddy/ALB) with TLS termination.
- [ ] `GITHUB_TOKEN_ENCRYPTION_KEY` generated via `openssl rand -hex 32` and backed up in secret manager (use `GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS` + `GITHUB_TOKEN_KEY_VERSION` for zero-downtime key rotation).
- [ ] Public HTTPS URL configured on the GitHub App pointing to `/api/v1/github/webhooks` with matching `GITHUB_WEBHOOK_SECRET`.
- [ ] Periodic monitoring of `GET /api/v1/health` and `GET /api/v1/ai/health` (authenticated).
