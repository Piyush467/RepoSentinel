# Local Development Setup

## 1. System Prerequisites

Verify tool versions before installing dependencies:

```bash
node -v    # Requires >= 20.9.0 (tested on v22.21.1)
pnpm -v    # Requires >= 9.0.0 (tested on 10.34.10)
docker --version
docker compose version
```

If your system Node.js version is below `20.9.0`, install Node 22 LTS via `nvm` (`nvm install 22 && nvm use 22`) rather than altering system-managed packages.

## 2. Install Workspace Dependencies

From the repository root:

```bash
pnpm install
```

## 3. Configure Environment Variables

Copy `.env.example` to `.env` at the repository root:

```bash
cp .env.example .env
```

Generate a secure `JWT_SECRET` (at least 32 characters) and set it in `.env`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Authentication & Ingestion Configuration (with 8 GB RAM Defaults)

- `JWT_SECRET`: Required (`>= 32` chars; placeholder rejected in production)
- `JWT_ACCESS_EXPIRES_IN`: `15m`
- `JWT_REFRESH_EXPIRES_DAYS`: `7`
- `BCRYPT_SALT_ROUNDS`: `12`
- `AUTH_RATE_LIMIT_WINDOW_MS`: `900000`
- `AUTH_RATE_LIMIT_MAX_ATTEMPTS`: `20`
- `REPOSITORY_STORAGE_PATH`: `./storage/repositories` (resolved relative to monorepo root, outside `server/src` and `client/src`)
- `MAX_UPLOAD_SIZE_MB`: `25`
- `MAX_ARCHIVE_EXTRACTED_SIZE_MB`: `100`
- `MAX_ARCHIVE_FILE_COUNT`: `5000`
- `MAX_SINGLE_FILE_SIZE_MB`: `2`
- `GITHUB_REQUEST_TIMEOUT_MS`: `15000`
- `INGESTION_WORKER_CONCURRENCY`: `2`
- `CODE_INTELLIGENCE_WORKER_CONCURRENCY`: `1` (bounded to avoid parsing multiple large repositories simultaneously on 8 GB RAM)
- `CODE_INTELLIGENCE_QUEUE_NAME`: `code-intelligence`
- `SECURITY_ANALYSIS_QUEUE_NAME`: `security-analysis`
- `SECURITY_ANALYSIS_WORKER_CONCURRENCY`: `1` (bounded to avoid parallel Semgrep/AST memory spikes)
- `SEMGREP_BIN`: `semgrep` (optional CLI; missing binary marks Semgrep `SKIPPED_UNAVAILABLE`)
- `SEMGREP_TIMEOUT_MS`: `60000`
- `SEMGREP_MAX_OUTPUT_MB`: `16`
- `OSV_API_URL`: `https://api.osv.dev/v1` (public API, zero API keys required)
- `OSV_TIMEOUT_MS`: `15000`
- `OSV_BATCH_SIZE`: `100`
- `EMBEDDING_PROVIDER`: `local` (CPU-only HuggingFace Transformers inference; no paid keys)
- `EMBEDDING_MODEL`: `Xenova/all-MiniLM-L6-v2` (384-dimensional normalized vectors, quantized `q8` ~23 MB download on first use)
- `EMBEDDING_DIMENSIONS`: `384`
- `EMBEDDING_BATCH_SIZE`: `8`
- `EMBEDDING_CACHE_DIR`: `./storage/models` (persists downloaded model artifacts for offline reuse)
- `QDRANT_COLLECTION_NAME`: `reposentinel_chunks`
- `RAG_QUEUE_NAME`: `rag-indexing`
- `RAG_WORKER_CONCURRENCY`: `1` (single model instance & worker concurrency suited for 8 GB RAM / Intel i5)
- `RAG_MAX_CHUNK_CHARS`: `1800`
- `RAG_CHUNK_OVERLAP_LINES`: `5`
- `RAG_MIN_RELEVANCE_SCORE`: `0.2`
- `START_EMBEDDED_WORKER`: `true` (set `false` when running `pnpm dev:worker` separately)
- `TEST_DATABASE_URL`: `postgresql://reposentinel:reposentinel_dev_password@localhost:5432/reposentinel_test?schema=public`
- `AI_PRIMARY_PROVIDER`: `gemini` (`gemini` or `ollama`)
- `AI_FALLBACK_PROVIDER`: `ollama` (`gemini` or `ollama`)
- `AI_FALLBACK_ENABLED`: `true` (set `false` to disable automatic fallback on eligible primary failures)
- `AI_MAX_RETRIES`: `2` (bounded transient retry count `0..5`)
- `AI_RETRY_BASE_DELAY_MS`: `500` (exponential backoff base delay with jitter)
- `GEMINI_API_KEY`: Optional server-side Google AI Studio API key (never expose to frontend or commit)
- `GEMINI_MODEL`: `gemini-3.5-flash-lite` (configurable Gemini model identifier)
- `GEMINI_TIMEOUT_MS`: `30000` (request timeout in milliseconds)
- `OLLAMA_ENABLED`: `false` (keep disabled on 8 GB RAM unless running local Ollama intentionally)
- `OLLAMA_BASE_URL`: `http://localhost:11434`
- `OLLAMA_MODEL`: `qwen2.5-coder:7b`
- `OLLAMA_TIMEOUT_MS`: `45000`
- `ASSISTANT_MAX_CONTEXT_CHARS`: `14000` (bounded LLM prompt budget for evidence & metadata)
- `ASSISTANT_MAX_HISTORY_TURNS`: `6` (bounded recent conversation turns included per turn)
- `ASSISTANT_MAX_RETRIEVAL_ATTEMPTS`: `2` (initial retrieval + at most 1 bounded query rewrite)
- `ASSISTANT_MAX_EVIDENCE_ITEMS`: `14` (maximum evidence blocks per assistant turn)

No paid API keys or GitHub tokens are required (`GEMINI_API_KEY` may remain empty for local development and automated tests).

## 4. Start Docker Infrastructure

Start PostgreSQL 16, Redis 7 (`noeviction`), and Qdrant:

```bash
pnpm docker:up
```

Check container health:

```bash
pnpm docker:ps
```

Create the isolated test database (once, if not already created):

```bash
docker exec reposentinel-postgres psql -U reposentinel -d postgres -c "CREATE DATABASE reposentinel_test;"
```

Stop containers when finished (volumes are preserved):

```bash
pnpm docker:down
```

## 5. Database Setup (Prisma)

Validate the Prisma schema, generate the client, and apply migrations:

```bash
pnpm db:validate
pnpm db:generate
pnpm db:migrate
```

## 6. Build Shared Contracts

Build `@reposentinel/shared` before running or building `server` in standalone mode:

```bash
pnpm build:shared
```

## 7. Run the Applications & Worker

### Option A: Default (Embedded BullMQ Worker)

Run both backend (with embedded ingestion worker) and frontend:

```bash
pnpm dev
```

### Option B: Separate API and Standalone Worker Processes

Set `START_EMBEDDED_WORKER=false` in `.env`, then run in separate terminals:

```bash
pnpm dev:server
pnpm dev:worker
pnpm dev:client
```

### Optional Local Scanner Setup (Linux Mint / Ubuntu): Semgrep Community Edition

Semgrep runs purely locally with shell interpolation disabled (`execFile` + curated OSS rule YAML `reposentinel-oss.yml`):

```bash
# Recommended on Ubuntu / Linux Mint 21+ / 22+
sudo apt update && sudo apt install -y pipx
pipx install semgrep
pipx ensurepath
semgrep --version
```

If Semgrep is not installed, scans continue cleanly with `semgrepStatus = SKIPPED_UNAVAILABLE` and overall scan status `PARTIAL` so missing coverage is never reported as zero findings.

### Local Embedding Cache & Offline Usage (Part 6)

- The local embedding model `Xenova/all-MiniLM-L6-v2` (`dtype: q8`, `384` dimensions) downloads once (~23 MB ONNX + tokenizer JSON files) into `EMBEDDING_CACHE_DIR` (`./storage/models`) via IPv4-safe HTTPS requests and is reused across runs without a GPU.
- Once cached inside `./storage/models`, local embedding inference works completely offline. If the model has not yet been downloaded and the machine is offline, indexing/semantic search returns an explicit initialization error without substituting fake vectors.

### AI Providers: Gemini & Optional Ollama Fallback (Part 7)

- **Configure Gemini (primary):** Set `GEMINI_API_KEY` in root `.env` (keep `AI_PRIMARY_PROVIDER=gemini` and `GEMINI_MODEL=gemini-3.5-flash-lite`). Never commit `.env` or place API keys in documentation or client code.
- **Enable Ollama (optional local fallback):** Ensure Ollama is installed and running on the host (`http://localhost:11434`), manually pull a model suited for your RAM (`ollama pull qwen2.5-coder:7b` or a smaller quantized tag for 8 GB RAM), and set `OLLAMA_ENABLED=true` in `.env`. RepoSentinel never auto-downloads Ollama models.
- **Fallback behavior:** Transient failures, rate limits, quota exhaustion, timeouts, and missing models on the primary provider fall back to the configured secondary provider when `AI_FALLBACK_ENABLED=true` and the fallback provider is enabled/configured. Authentication errors (`AUTH_ERROR`), invalid requests (`INVALID_REQUEST`), and malformed outputs never trigger fallback.
- **Verify provider health:** Sign in to the web UI and open `/settings` ("AI Generation Providers"), or query `GET /api/v1/ai/health` with an authenticated session cookie.
- **Free-tier & quota notes:** Gemini AI Studio free-tier keys enforce per-project RPM/TPM/RPD caps, and older model aliases (such as `gemini-2.5-flash`) may return `404 NOT_FOUND` on newer projects. Automated `pnpm test` mocks all external LLM calls and clears `GEMINI_API_KEY` / disables Ollama in `server/tests/setup.ts` so credentials are never required to run tests.
- **AI Code Review & Safe Patches (Part 9):** Configured via `CODE_REVIEW_QUEUE_NAME=code-review`, `CODE_REVIEW_WORKER_CONCURRENCY=1`, `CODE_REVIEW_MAX_FILES=12`, and `CODE_REVIEW_BATCH_SIZE=3`. Reviews run asynchronously on Redis/BullMQ (or embedded worker), never modify imported files on disk (`applied: false`), and never execute generated code or repository scripts.

## 8. Archive Safety & Known Limitations (Parts 3–6)

- Only `.zip` uploads and public `https://github.com/owner/repo` (or `/tree/branch`) imports are supported; private GitHub repositories are deferred to a later phase.
- Uploaded source code is never executed and imported project dependencies are never installed.
- Symlinks, encrypted ZIP entries, path traversal (`../`), absolute paths, oversized files/archives, and non-GitHub redirects are rejected.
- Failed ZIP uploads delete temporary archives immediately and require re-uploading; failed public GitHub imports can be retried via `POST /api/v1/repositories/:id/retry`.
- Code intelligence currently parses JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`), TypeScript (`.ts`, `.mts`, `.cts`), TSX (`.tsx`), and Python (`.py`) via `web-tree-sitter` WASM grammars.
- Dependency resolution uses deterministic local rules (relative paths, extension inference, index files, non-executed `tsconfig.json`/`jsconfig.json` `baseUrl`/`paths`, Python package paths) rather than a full compiler type-checker; external packages and unresolvable imports are explicitly classified.
- Static analysis rules (curated JS/TS/Python Semgrep OSS patterns) and regex/entropy secret detection improve security visibility but cannot guarantee detection of every vulnerability or custom credential format.
- Secret values are never stored or returned raw; only masked previews and one-way deduplication fingerprints are persisted. Credentials are never tested against live external services.
- RAG sensitive-content protection blocks `.env`, `.pem`/`.key` files, private keys, and high-confidence secret dumps while redacting inline regex-matched credentials (`[REDACTED_CREDENTIAL_LINE]`), though custom secret formats outside known rules cannot be guaranteed redacted.

## 9. Verification Commands

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```
