# Technical Decisions

## Part 1: Foundation & Monorepo

### 1. pnpm Workspaces & Shared Contract Package

- **Decision:** Use `pnpm` workspaces with `@reposentinel/shared` compiled to ESM (`NodeNext`) + `.d.ts` declarations and transpiled by Next.js via `transpilePackages`.
- **Rationale:** Prevents type drift between the Express API and Next.js frontend. Both workspaces validate API payloads against the exact same Zod schemas.

### 2. Separation of `app.ts` and `server.ts`

- **Decision:** Export `createApp()` from `server/src/app.ts` and keep HTTP listening, Prisma boot connection, and `SIGINT`/`SIGTERM` shutdown in `server/src/server.ts`.
- **Rationale:** Enables fast Supertest integration testing without binding ports or leaking open handles.

### 3. Express 5 + Zod Startup Validation

- **Decision:** Validate all environment variables via Zod in `server/src/config/env.ts` on module load, failing fast if required infrastructure or security variables are invalid while keeping optional AI keys (`GEMINI_API_KEY`) non-blocking.
- **Rationale:** Catches misconfigured `.env` files immediately while allowing local development without paid AI keys.

### 4. Prisma 6 LTS over Unstable Release Candidates

- **Decision:** Pin `prisma` and `@prisma/client` to `6.19.x` rather than `8.0.0-rc`, and pin `typescript` to `5.8.x` for compatibility with `eslint-config-next` (`<6.1.0`) and `typescript-eslint`.
- **Rationale:** Ensures predictable migrations and clean ESLint/TypeScript integration.

### 5. Resource-Conscious Docker Compose Topology

- **Decision:** Run PostgreSQL 16, Redis 7, and Qdrant in `infrastructure/docker-compose.yml` with explicit memory limits (`512m` PostgreSQL, `192m` Redis with `128mb` maxmemory, `512m` Qdrant), health checks, and named persistent volumes. Keep Ollama on the host machine.
- **Rationale:** Fits comfortably within an 8 GB RAM development laptop while reserving host resources for local Ollama models in later phases.

### 6. Dark-First Developer UI Without Mocked Data

- **Decision:** Build the full 10-item navigation shell and live `/api/v1/health` telemetry card while rendering explicit empty/placeholder views for upcoming modules.
- **Rationale:** Avoids misleading fake metrics while giving the team a clean shell to attach real features onto incrementally.

---

## Part 2: Authentication & Token Security

### 7. HTTP-Only Cookies Over Browser Storage

- **Decision:** Store both `rs_access_token` (15m JWT, `Path=/`) and `rs_refresh_token` (7d opaque random token, `Path=/api/v1/auth`) exclusively in `httpOnly`, `sameSite: "lax"` cookies (`secure: true` in production).
- **Rationale:** Prevents JavaScript access to credentials via XSS (`localStorage`/`sessionStorage` are never used), restricts refresh cookies strictly to `/api/v1/auth`, and enables seamless cross-origin authenticated requests with strict `CLIENT_URL` CORS validation.

### 8. Hashed Rotating Refresh Tokens with Family Reuse Detection

- **Decision:** Generate 48-byte CSPRNG opaque refresh tokens, store only their SHA-256 hex digest in `refresh_tokens`, associate tokens with a `familyId`, and perform atomic conditional rotation (`revokedAt IS NULL`).
- **Rationale:** If a database leak occurs, raw refresh tokens cannot be recovered. If an attacker or stale client replays a previously rotated refresh token (`revokedAt !== null`), the backend detects reuse and immediately revokes every active token in that `familyId`.

### 9. Immediate Session Invalidation via `tokenVersion`

- **Decision:** Store an integer `tokenVersion` on `User` (`tv` claim inside access JWTs) and increment it atomically alongside revoking all active refresh tokens on password change.
- **Rationale:** Eliminates sub-second rounding ambiguity between JWT `iat` (whole seconds) and millisecond DB timestamps, guaranteeing that older access tokens fail immediately after password changes.

### 10. Anti-Enumeration, Rate Limiting & RBAC Foundation

- **Decision:** Normalize all emails via Zod (`trim().toLowerCase()`), perform a dummy `bcryptjs` comparison when a login email does not exist, return identical generic `401 INVALID_CREDENTIALS` responses, rate-limit `/register` and `/login` with `express-rate-limit`, and introduce `UserRole` (`USER`, `ADMIN`) with reusable `requireRole(...)` middleware.
- **Rationale:** Prevents timing/error-based email enumeration and brute-force credential stuffing while providing clean role enforcement for future administrative endpoints.

### 11. Isolated Test Database (`reposentinel_test`)

- **Decision:** Run Vitest + Supertest integration tests exclusively against `reposentinel_test` via `TEST_DATABASE_URL` and explicit DB name guards in [run-tests.mjs](../../server/scripts/run-tests.mjs) and [auth.test.ts](../../server/tests/auth.test.ts), and isolate BullMQ tests via `INGESTION_QUEUE_NAME=repository-ingestion-test`.
- **Rationale:** Ensures `beforeEach` table cleanup never touches local development data in `reposentinel` and test jobs never collide with a running development worker.

---

## Part 3: Repository Ingestion & Archive Security

### 12. Streaming `yauzl` Extraction Over In-Memory ZIP Libraries

- **Decision:** Use `yauzl` in `lazyEntries: true` streaming mode rather than in-memory libraries such as `adm-zip`.
- **Rationale:** Prevents memory spikes on an 8 GB RAM machine, enforces `MAX_SINGLE_FILE_SIZE_MB` and `MAX_ARCHIVE_EXTRACTED_SIZE_MB` on actual decompressed stream bytes (defeating spoofed ZIP headers / ZIP bombs), rejects Unix symlinks (`0o120000`) and encrypted entries, and enforces strict `path.resolve` containment inside `${REPOSITORY_STORAGE_PATH}/repos/<repositoryId>`.

### 13. SSRF-Hardened Public GitHub Importer

- **Decision:** Strictly parse `https://github.com/owner/repo` (and `/tree/branch`) with zero embedded credentials, construct API URLs internally, and follow up to 3 redirects manually only to allowlisted GitHub domains (`github.com`, `api.github.com`, `codeload.github.com`, `objects.githubusercontent.com`) with timeouts and download byte limits.
- **Rationale:** Eliminates arbitrary host fetches, internal network SSRF, and unbounded archive downloads while supporting standard GitHub CDN zipball redirects.

### 14. BullMQ + Redis (`noeviction`) with Configurable Embedded/Standalone Worker

- **Decision:** Configure Redis with `--maxmemory-policy noeviction` and `INGESTION_WORKER_CONCURRENCY=2`, supporting both an embedded worker in `server.ts` (`START_EMBEDDED_WORKER=true`) and a standalone `worker.ts` process (`START_EMBEDDED_WORKER=false` + `pnpm dev:worker`).
- **Rationale:** Prevents Redis from evicting BullMQ job state under memory pressure while keeping single-command local startup simple for a 3-person team and allowing separate worker scaling when needed.

### 15. Metadata-Only PostgreSQL Indexing & Isolated Disk Storage

- **Decision:** Store extracted source files under `REPOSITORY_STORAGE_PATH/repos/<repositoryId>` outside application source directories and store only file metadata (`relativePath`, `language`, `sizeBytes`, `sha256Hash`, `lineCount`) in `repository_files`.
- **Rationale:** Keeps PostgreSQL compact, avoids exposing absolute local `storagePath` values over the API, and cleans up disk directories cleanly on failure or repository deletion.

---

## Part 4: Code Intelligence (Tree-sitter AST & Dependency Graph)

### 16. `web-tree-sitter` + `tree-sitter-wasms` Over Native C++ Grammars

- **Decision:** Use `web-tree-sitter` (`0.24.7`) with prebuilt `tree-sitter-wasms` (`0.1.13`) WASM grammars rather than native `node-gyp` `tree-sitter` C++ addons.
- **Rationale:** Native `tree-sitter@0.25.x` had peer-dependency conflicts with available grammar packages and adds brittle C++ toolchain requirements across student machines, whereas WASM runs identically on Node 22 Linux without native builds while keeping `Parser`/`Tree` memory explicitly freed after every file.

### 17. Deterministic Non-Executing Dependency Resolution

- **Decision:** Resolve imports using filesystem index matching (`RepositoryFile` records), relative path normalization, ESM `.js`-to-`.ts` remapping, directory `index.*`/`__init__.py` conventions, and comment-stripped JSON parsing of `tsconfig.json`/`jsconfig.json` `baseUrl`/`paths`.
- **Rationale:** Imported source code and build/config scripts must never be executed or `npm install`ed. Explicitly distinguishing `INTERNAL_RESOLVED`, `EXTERNAL_PACKAGE`, `UNRESOLVED`, and `UNSUPPORTED` keeps dependency graphs honest without claiming compiler/LSP-level type resolution.

### 18. Directed `Source -> Imported` Graph & Tarjan SCC Cycle Detection

- **Decision:** Model edges from importing module to imported module, run Tarjan's Strongly Connected Components algorithm for $O(V + E)$ cycle detection (including self-loops), and isolate code intelligence onto its own BullMQ queue (`CODE_INTELLIGENCE_WORKER_CONCURRENCY=1`).
- **Rationale:** Dedicated queue concurrency (`1`) prevents simultaneous AST parsing of large repositories on an 8 GB RAM host from starving ingestion workers, and atomic replacement inside a PostgreSQL transaction guarantees idempotent re-analysis with zero duplicate symbols or edges.

### 19. Dynamic Client-Only Graph Rendering (`@xyflow/react`)

- **Decision:** Render the interactive dependency graph with `@xyflow/react` loaded via `next/dynamic(..., { ssr: false })` and bounded by `maxNodes` (default `120`, max `250`).
- **Rationale:** Prevents Next.js SSR DOM errors and keeps large repositories responsive inside the browser while still highlighting cyclic modules and incoming/outgoing edges.

---

## Part 5: Static Analysis & Security Intelligence

### 20. Controlled Semgrep Wrapper & Explicit Partial Coverage Tracking

- **Decision:** Execute `semgrep` exclusively via `execFile` (`shell: false`), strict timeout/buffer bounds, `--metrics=off`, `--no-git-ignore`, and curated offline OSS YAML rules (`reposentinel-oss.yml`), marking missing installations as `SKIPPED_UNAVAILABLE` and overall scan status as `PARTIAL`.
- **Rationale:** Imported code is untrusted; avoiding shell interpolation eliminates command injection, bounded subprocess limits fit 8 GB RAM laptops, and tracking per-scanner failure explicitly ensures an unavailable tool is never mistaken for a zero-vulnerability clean result.

### 21. Zero-Raw-Secret Persistence & Contextual Secret Rules

- **Decision:** Combine known token prefixes (`AKIA`/`ASIA`, `ghp_`/`github_pat_`, Stripe `sk_live_`, Slack `xox*`, Google `AIza`, SendGrid `SG.`, PEM headers, DB URIs, JWT structure validation) with placeholder/env-ref filtering and Shannon entropy checks, storing only `maskLineWithSecret(...)` output and irreversible SHA-256 deduplication fingerprints.
- **Rationale:** Prevents RepoSentinel's own PostgreSQL tables, logs, and API responses from becoming a secondary credential leak, without ever sending unverified secrets over the network.

### 22. Safe Lockfile Extraction + Batched OSV.dev Queries

- **Decision:** Parse 7 manifest/lockfile formats (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `requirements.txt`, `poetry.lock`, `Cargo.lock`, `go.sum`) directly in Node without installing repository dependencies, querying OSV.dev in bounded batches with TTL caching and explicit HTTP 429/timeout failure reporting.
- **Rationale:** Keeps zero execution guarantees intact, requires no API key, reduces external HTTP volume, and clearly distinguishes unreachable OSV checks from genuinely clean dependency trees.

### 23. Explainable AST Quality Formulas & Token-Window Duplicate Detection

- **Decision:** Reuse the `web-tree-sitter` WASM loader to compute exact AST cyclomatic complexity ($1 + \text{decision points}$), function lengths, nesting depths, parameter counts, a bounded Maintainability Indicator ($\text{clamp}(100 - 3.5 \max(0, \overline{CC} - 1) - 0.15\cdot \text{maxFnLen} - 4\cdot\text{maxDepth} - 0.03\cdot\text{LOC}, 0, 100)$), and normalized 25-token sliding-window duplicate detection (returning `null` AST scores for unsupported languages).
- **Rationale:** Avoids opaque heuristics or inventing metrics for unsupported languages while surfacing actionable complexity hotspots and renamed-variable clones.

---

## Part 6: Repository-Aware RAG, Local Embeddings & Qdrant Indexing

### 24. Local CPU `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`

- **Decision:** Run `Xenova/all-MiniLM-L6-v2` (`384` dimensions, `q8` quantized ONNX) on CPU with a single lazy-initialized singleton (`EMBEDDING_BATCH_SIZE=8`, `RAG_WORKER_CONCURRENCY=1`), persisting model files in `EMBEDDING_CACHE_DIR` (`./storage/models`) and forcing IPv4-safe HTTPS resolution for model Hub downloads.
- **Rationale:** Avoids paid embedding APIs and fits comfortably inside an 8 GB RAM / Intel i5 Linux laptop without loading duplicate model instances or hitting dual-stack Node IPv6 timeouts during initial Hub downloads.

### 25. Shared Qdrant Collection (`reposentinel_chunks`) with Repository Payload Filtering

- **Decision:** Store all chunk vectors in one shared Qdrant collection (`reposentinel_chunks`, Cosine distance, indexed keyword filters on `repositoryId` and `language`) using deterministic UUIDv4-formatted SHA-256 point IDs (`buildDeterministicPointUuid`), verifying vector dimensions strictly without ever auto-deleting collections on schema conflict.
- **Rationale:** Prevents Qdrant collection proliferation across many user repositories, keeps indexing retries idempotent without duplicate vectors, and enforces repository isolation cleanly.

### 26. AST-Prioritized Chunking, Sensitive-Content Redaction & Incremental Diffing

- **Decision:** Prioritize functions/methods/classes/interfaces over raw line splits, exclude `.env`/key/private-key files while redacting inline detected credential lines (`[REDACTED_CREDENTIAL_LINE]`), skip unchanged chunks matching `(qdrantPointId, contentHash)`, and fuse Qdrant + PostgreSQL lexical results with Reciprocal Rank Fusion ($k=60$).
- **Rationale:** Preserves intact semantic units and exact `startLine`–`endLine` citations, ensures raw secrets never enter Qdrant, avoids re-embedding unchanged files, and pairs natural-language recall with exact symbol/filename matching.

### 27. Official `@google/genai` SDK + Optional Ollama Fallback Separated from Embeddings

- **Decision:** Implement LLM generation behind a provider-neutral `AiProvider` interface (`generate`, `generateStructured`, `healthCheck`) using `@google/genai` (`gemini-3.5-flash-lite` default) as primary and optional local Ollama (`OLLAMA_ENABLED=false` default) as fallback, with Zod-validated JSON schemas (`z.toJSONSchema`), bounded jittered retries, and strict non-fallback on auth/invalid-request/malformed-output errors.
- **Rationale:** Keeps AI credentials server-side, avoids pulling large local models onto an 8 GB RAM laptop automatically, prevents retry storms or silent fallbacks on invalid credentials/requests, and keeps Part 6's local MiniLM embedding pipeline completely independent.

### 28. LangGraph.js Bounded StateGraph with Server-Side Evidence & Citation Grounding

- **Decision:** Orchestrate the Part 8 repository assistant using `@langchain/langgraph` (`StateGraph` + `Annotation.Root`) with bounded loops (`ASSISTANT_MAX_RETRIEVAL_ATTEMPTS=2`, max 1 citation repair pass), deterministic evidence-sufficiency gates, untrusted-data tag escaping, and server-side resolution of `evidenceId` tags into persisted `MessageCitation` rows.
- **Rationale:** `@langchain/langgraph` `1.8.0` integrates cleanly with Node 22 ESM and Zod v4, gives explicit state transitions and SSE progress hooks, prevents infinite agent loops or hallucinated file/line citations, and strictly isolates repository contents as untrusted data.

### 29. Proposal-Only Safe Patches & Transparent Deterministic Change Impact Risk (Part 9)

- **Decision:** Execute Part 9 code reviews asynchronously via BullMQ (`CODE_REVIEW_QUEUE_NAME`, concurrency `1`) in bounded batches (`CODE_REVIEW_MAX_FILES=12`, `CODE_REVIEW_BATCH_SIZE=3`), verify every finding's line range and excerpt against disk sources, validate `ProposedPatch` records purely in memory using SHA-256 hashes + Tree-sitter WASM `parseSourceCode` (with `applied` fixed to `false` and automatic `STALE` invalidation on disk drift), and score Change Impact Risk deterministically (`0..100`) from Part 4 dependents, cycles, AST complexity/symbol counts, and open Critical/High security findings.
- **Rationale:** Ensures imported repositories remain strictly read-only and non-executable on disk, gives engineers auditable risk breakdowns instead of opaque LLM numbers, and reuses Parts 4–8 graph, security, sanitization, and AI provider infrastructure without duplication.

### 30. Database-Aggregated Analytics & Synchronous PDF/CSV Reports (`pdfkit`) Without Synthetic Snapshots (Part 10)

- **Decision:** Implement Part 10 analytics (`server/src/modules/analytics/`) via batched Prisma `groupBy`/`aggregate` queries across indexed timestamps (`ScanFinding(repositoryId, createdAt)` and `CodeReview(ownerId, createdAt)` via migration `20261213145257_add_analytics_query_indexes`), compute composite repository health (`0..100` weighted over available domains or `"Not enough data"`) without synthetic score imputation, build zero-dependency accessible SVG/CSS charts in `client/src/components/charts/analytics-charts.tsx`, and generate reports synchronously on demand via pure-Node `pdfkit` PDF buffers and formula-sanitized bounded CSV streams (`MAX_EXPORT_ROWS=500`).
- **Rationale:** Avoids heavy headless browser dependencies (Chromium) on an 8 GB RAM host, prevents N+1 queries and unnecessary snapshot tables, ensures no sensitive report files or raw source code persist on disk, and keeps historical trend reporting strictly faithful to actual persisted timestamps.
