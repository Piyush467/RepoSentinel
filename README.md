# RepoSentinel

RepoSentinel is an AI-powered repository intelligence and software quality analysis platform. It is designed to parse source-code repositories with AST/Tree-sitter, build dependency graphs, detect bugs and security risks, support repository-aware RAG conversations with file and line citations, perform code reviews, analyze change impact, and generate technical reports.

> **Current Phase:** Part 10 — Advanced Dashboard, Analytics & Reports.

## Technology Stack

- **Monorepo:** `pnpm` workspaces (`client`, `server`, `packages/shared`)
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, `lucide-react`, React Hook Form, Zod, TanStack Query, `@xyflow/react`
- **Backend:** Node.js (`>=20.9`), Express.js 5, TypeScript, Prisma ORM, BullMQ, `@google/genai`, `@langchain/langgraph`, `web-tree-sitter`, `tree-sitter-wasms`, `@huggingface/transformers`, `@qdrant/js-client-rest`, `pdfkit`, Multer, yauzl, Zod
- **Infrastructure (Docker Compose):** PostgreSQL 16, Redis 7 (`noeviction` for BullMQ), Qdrant
- **AI Providers (Part 7):** Google Gemini API via `@google/genai` (primary) + optional Ollama HTTP inference (fallback); local `Xenova/all-MiniLM-L6-v2` remains dedicated to RAG embeddings

## Directory Structure

```text
RepoSentinel/
├── client/                  # Next.js 16 App Router frontend
│   ├── public/
│   └── src/
│       ├── app/             # Route entries & global styles
│       ├── components/      # UI primitives (shadcn/ui) & shell layout
│       ├── features/        # Feature-level UI modules
│       ├── hooks/           # TanStack Query hooks
│       ├── lib/             # API client & helpers
│       └── types/           # Re-exported shared types
├── server/                  # Express 5 + Prisma backend API
│   ├── prisma/              # Prisma schema & migrations
│   └── src/
│       ├── config/          # Env validation & Prisma client
│       ├── middleware/      # Auth, validation, rate-limit, error handlers
│       ├── modules/         # /api/v1 modules (health, auth, repositories, code-intelligence, security-analysis, rag, ai, assistant, code-review, analytics, reports)
│       ├── queues/          # BullMQ Redis queue producers (ingestion, code intel, security scan, rag indexing, code review)
│       ├── services/        # Ingestion, ZIP safety, Code Intelligence, Security & Quality, RAG, AI providers, LangGraph assistant, Code Review & Impact
│       ├── utils/           # Logger, AppError, passwords, JWTs, cookies
│       ├── workers/         # BullMQ workers for ingestion, code intel, security scans, RAG indexing, and code review
│       ├── app.ts           # Express app factory (testable independently)
│       ├── server.ts        # HTTP server + optional embedded worker
│       └── worker.ts        # Standalone BullMQ worker entrypoint
├── packages/
│   └── shared/              # @reposentinel/shared (Zod schemas & TS types)
├── infrastructure/
│   └── docker-compose.yml   # PostgreSQL 16, Redis 7, Qdrant
├── docs/
│   ├── api/                 # API endpoint specifications
│   ├── architecture/        # System overview & technical decisions
│   └── development/         # Local setup & developer guide
├── .env.example             # Environment variable template
├── pnpm-workspace.yaml      # pnpm workspace definition
└── package.json             # Root orchestration scripts
```

## Prerequisites

- **Node.js:** `>= 20.9.0` (verified with `v22.21.1`)
- **pnpm:** `>= 9.0.0` (verified with `10.34.10`)
- **Docker & Docker Compose** (for PostgreSQL 16, Redis 7, and Qdrant)

## Quick Start

1. **Install dependencies:**

   ```bash
   pnpm install
   ```

2. **Create local environment file and generate a `JWT_SECRET` (at least 32 characters):**

   ```bash
   cp .env.example .env
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   Paste the generated value into `JWT_SECRET` inside `.env`.

3. **Start infrastructure services (PostgreSQL, Redis, Qdrant):**

   ```bash
   pnpm docker:up
   ```

4. **Build shared package and generate Prisma client:**

   ```bash
   pnpm build:shared
   pnpm db:generate
   ```

5. **Run initial database migration:**

   ```bash
   pnpm db:migrate
   ```

6. **Start backend and frontend in separate terminals (or together):**

   ```bash
   pnpm dev:server
   pnpm dev:client
   ```

   Or run both in parallel:

   ```bash
   pnpm dev
   ```

## Local URLs

- **Frontend (Next.js):** `http://localhost:3000`
- **Backend API (Express):** `http://localhost:4000/api/v1`
- **Health Check:** `http://localhost:4000/api/v1/health`
- **Qdrant REST / Dashboard:** `http://localhost:6333` (`http://localhost:6333/dashboard`)
- **PostgreSQL:** `localhost:5432`
- **Redis:** `localhost:6379`

## Available Root Scripts

| Script              | Description                                                        |
| ------------------- | ------------------------------------------------------------------ |
| `pnpm dev`          | Run client and server in parallel watch mode                       |
| `pnpm dev:client`   | Start Next.js 16 dev server on port 3000                           |
| `pnpm dev:server`   | Start Express 5 dev server (and embedded worker) on 4000           |
| `pnpm dev:worker`   | Start standalone BullMQ worker (set `START_EMBEDDED_WORKER=false`) |
| `pnpm build`        | Build `shared`, `server`, and `client` in dependency order         |
| `pnpm typecheck`    | Run TypeScript `--noEmit` across all workspaces                    |
| `pnpm lint`         | Run ESLint across all workspaces                                   |
| `pnpm test`         | Run backend integration tests against `reposentinel_test`          |
| `pnpm format`       | Format repository files with Prettier                              |
| `pnpm format:check` | Verify Prettier formatting                                         |
| `pnpm db:generate`  | Generate Prisma Client                                             |
| `pnpm db:validate`  | Validate `server/prisma/schema.prisma`                             |
| `pnpm db:migrate`   | Run `prisma migrate dev`                                           |
| `pnpm docker:up`    | Start PostgreSQL, Redis, and Qdrant containers                     |
| `pnpm docker:down`  | Stop Docker Compose services                                       |
| `pnpm docker:ps`    | Inspect Docker container status                                    |

## Documentation Index

- [Local Setup Guide](docs/development/local-setup.md)
- [GitHub Integration & PR Automation Setup](docs/development/github-integration.md)
- [System Architecture Overview](docs/architecture/system-overview.md)
- [AI Provider Architecture](docs/architecture/ai-providers.md)
- [Technical Decisions](docs/architecture/technical-decisions.md)
- [API Reference](docs/api/README.md)
- [Project Status](docs/PROJECT_STATUS.md)
- [Development Log](docs/DEVELOPMENT_LOG.md)
- [Final Audit Report](docs/FINAL_AUDIT_REPORT.md)
- [Security Audit Report](docs/SECURITY_AUDIT.md)
- [Testing Report](docs/TESTING_REPORT.md)
- [Deployment Guide](docs/DEPLOYMENT_GUIDE.md)
- [Demo & Verification Guide](docs/DEMO_GUIDE.md)
