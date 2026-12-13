# RepoSentinel Project Status

> Last verified: 2026-12-13 (Parts 1–12 complete & locally verified; ready for final-year project demonstration & deployment)

## Phase Summary

| Phase   | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Status                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Part 1  | Monorepo (`client`, `server`, `packages/shared`), Express 5, Next.js 16, Docker Compose (PostgreSQL 16, Redis 7, Qdrant)                                                                                                                                                                                                                                                                                                                                                      | Complete                                                                        |
| Part 2  | Cookie-based JWT + rotating refresh token authentication, RBAC, rate limiting                                                                                                                                                                                                                                                                                                                                                                                                 | Complete                                                                        |
| Part 3  | Asynchronous repository ingestion (ZIP upload + public GitHub import), archive safety, file discovery                                                                                                                                                                                                                                                                                                                                                                         | Complete                                                                        |
| Part 4  | Tree-sitter AST parsing (`web-tree-sitter` WASM), symbol extraction, dependency resolution, Tarjan SCC cycle detection, dependency graph & impact UI                                                                                                                                                                                                                                                                                                                          | Complete                                                                        |
| Part 5  | Static security & quality intelligence (Semgrep CLI wrapper, masked secret scanner, OSV.dev lockfile CVEs, AST complexity/duplicate metrics, triage API & dashboards)                                                                                                                                                                                                                                                                                                         | Complete                                                                        |
| Part 6  | Repository-aware RAG foundation (AST-aware chunking, sensitive-content filtering, local CPU `Xenova/all-MiniLM-L6-v2` 384-d embeddings, Qdrant vector storage, incremental indexing, RRF hybrid search, `/ai-assistant` & repository detail UI)                                                                                                                                                                                                                               | Complete & Verified                                                             |
| Part 7  | AI provider abstraction & LLM integration (`@google/genai` Gemini primary + optional Ollama fallback, bounded jittered retries, Zod structured output validation, normalized errors/tokens/telemetry, authenticated `/api/v1/ai/health`, Settings provider status UI)                                                                                                                                                                                                         | Complete & Verified                                                             |
| Part 8  | AI repository assistant & agentic RAG workflow (`@langchain/langgraph` StateGraph, 11-category classification, AST/dependency/Qdrant hybrid retrieval, deterministic evidence evaluator & abstention, prompt-injection hardening, strict citation validator, SSE streaming, PostgreSQL conversation persistence, `/repositories/:id/assistant` UI)                                                                                                                            | Complete & Verified                                                             |
| Part 9  | AI code review, refactoring & change impact analysis (`CodeReview`, `ReviewFinding`, `RefactoringRecommendation`, `ProposedPatch` Prisma models, bounded BullMQ `code-review` worker, strict line/evidence grounding, non-applying safe patches with SHA-256 staleness & Tree-sitter WASM syntax checks, transparent deterministic change impact risk scoring, `/repositories/[id]/code-review` & `/impact-analysis` UI)                                                      | Complete & Verified                                                             |
| Part 10 | Advanced dashboard, analytics & reports (`server/src/modules/analytics/`, `server/src/modules/reports/` with `pdfkit` PDF & formula-safe CSV exports, deterministic `0..100` repository health scoring, global `/dashboard`, `/repositories/[id]/analytics`, `/security`, `/code-review/analytics`, and `/reports` UI, migration `20261213145257_add_analytics_query_indexes`)                                                                                                | Complete & Verified                                                             |
| Part 11 | GitHub integration, automation & system integration (`20261213155331_add_github_integration`, AES-256-GCM token encryption + key rotation, OAuth + S256 PKCE + auto refresh, GitHub App JWT + REST client, HMAC SHA-256 raw-body webhooks, idempotent deliveries, BullMQ `github-pr-review` worker, Part 9 PR review reuse & strict right-side diff line mapping, live head SHA revalidation, dry-run preview & publish, `/settings` & `/repositories/[id]/pull-requests` UI) | Complete (Local/Mocked Verified; Live GitHub PR Workflow Ready for Manual Test) |
| Part 12 | Testing, optimization, security audit & finalization (`23/23` suites `94/94` tests passed, webhook rate limit, OAuth refresh & open-redirect hardening, UI error-handling fixes, dead placeholder cleanup, Docker & build verification, `FINAL_AUDIT_REPORT.md`, `SECURITY_AUDIT.md`, `TESTING_REPORT.md`, `DEPLOYMENT_GUIDE.md`, `DEMO_GUIDE.md`)                                                                                                                            | Complete & Verified                                                             |

## Verified Part 6 Inventory

### Database & Migrations

- **Schema:** `server/prisma/schema.prisma` includes `CodeChunk`, `EmbeddingIndex`, `IndexingRun`, `Repository.ragIndexStatus`, `ChunkType`, `ChunkIndexStatus`, and `IndexingRunStatus`.
- **Migrations:** 7 migrations present in `server/prisma/migrations/`, including `20261212123205_add_rag_indexing`.
- **Migration Status:** Both `reposentinel` (`prisma migrate status`) and `reposentinel_test` (`prisma migrate deploy`) are up to date with zero pending migrations.

### Backend Services, Queues & API

- **AST Chunking & Secret Filtering:**
  - `server/src/services/rag/chunking/ast-chunker.service.ts`: AST symbol priority chunking, bounded splitting with line overlap, `FILE_SECTION` fallback, deterministic RFC 4122 UUID point IDs.
  - `server/src/services/rag/chunking/sensitive-filter.service.ts`: excludes `.env`, `.env.*` (except `.env.example`/`.env.sample`), key/certificate files (`.pem`, `.key`, etc.), private-key PEM content, and `>= 3` high-confidence credential files; redacts inline secret lines as `[REDACTED_CREDENTIAL_LINE]`.
- **Local CPU Embeddings:**
  - `server/src/services/rag/embeddings/local-embedding.service.ts`: singleton `LocalTransformersEmbeddingProvider` using `@huggingface/transformers` (`Xenova/all-MiniLM-L6-v2`, `dtype: "q8"`, `device: "cpu"`, 384-d L2-normalized vectors, batch size 8, cache dir `./storage/models`, IPv4-first DNS + `ipv4SafeFetch`).
  - Cached model files verified in `storage/models/Xenova/all-MiniLM-L6-v2/` (`config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/model_quantized.onnx`), and fresh download + CPU inference verified into `/tmp/minilm-fresh-verify`.
- **Qdrant Vector Store & Hybrid Retrieval:**
  - `server/src/services/rag/vector-store/qdrant-vector-store.service.ts`: collection `reposentinel_chunks`, 384-d Cosine distance, `repositoryId` + `language` keyword payload indexes, dimension mismatch guard (`VectorDimensionMismatchError`), point & repository cleanup.
  - `server/src/services/rag/retrieval/hybrid-retrieval.service.ts`: Qdrant vector search verified against PostgreSQL `CodeChunk` (`INDEXED` + `contentHash`), combined with PostgreSQL lexical matching and disk line verification via Reciprocal Rank Fusion ($k = 60$), graceful lexical fallback on semantic failure.
- **Worker, Queue, API & Cleanup:**
  - `server/src/queues/rag-indexing.queue.ts` and `server/src/workers/rag-indexing.worker.ts` (`RAG_WORKER_CONCURRENCY=1`), wired into `server/src/server.ts` and `server/src/worker.ts`.
  - `server/src/modules/rag/`: `POST /api/v1/repositories/:id/indexing`, `GET /api/v1/repositories/:id/indexing`, `GET /api/v1/repositories/:id/indexing/health`, `POST /api/v1/repositories/:id/search`, `GET /api/v1/repositories/:id/chunks` (authenticated, owner-scoped).
  - `server/src/modules/repositories/repositories.service.ts`: `deleteOwnedRepository` removes queued RAG jobs and deletes Qdrant repository points before deleting the repository record.

### Frontend & Shared Contracts

- `packages/shared/src/schemas/rag.schema.ts` & `packages/shared/src/types/rag.ts`
- `client/src/hooks/use-rag.ts`, `client/src/lib/api-client.ts`
- `client/src/app/ai-assistant/page.tsx` & `client/src/features/rag/rag-search-dashboard.tsx`
- `client/src/features/repositories/repository-detail.tsx` (RAG Vector Index & Hybrid Search summary card)

### Verification Results (2026-12-13)

- `pnpm db:validate` — Passed
- `node scripts/prisma-cli.mjs migrate status` (in `server/`) — 7 migrations found, database schema up to date
- `pnpm format:check` — Passed
- `pnpm typecheck` — Passed (`shared`, `server`, `client`)
- `pnpm lint` — Passed (`shared`, `client`, `server`)
- `pnpm build` — Passed (`shared`, `server`, `client`)
- `pnpm test` — Passed: 12 test files, 52 tests (includes `tests/rag-chunking-retrieval.test.ts`, `tests/rag-api-indexing.test.ts`, and live `tests/rag-live-qdrant.test.ts`)
- Real fresh download & CPU inference check (`Xenova/all-MiniLM-L6-v2` into temp dir) — Passed (28,698 ms download+load, 384-d unit-norm vectors, semantic similarity 0.6666 vs 0.0816)
- Real end-to-end BullMQ + API + MiniLM + Qdrant + PostgreSQL check — Passed (indexing, incremental skip, stale chunk removal, hybrid RRF citation accuracy, `.env` exclusion & inline PAT redaction, 404 IDOR check, cross-repo Qdrant isolation, repository delete cleanup)

### Known Constraints & Limitations

- Hardware profile defaults target Dell Latitude E7470 (Intel i5 6th gen, 8 GB RAM, CPU-only): `RAG_WORKER_CONCURRENCY=1`, `EMBEDDING_BATCH_SIZE=8`, singleton `q8` MiniLM model.
- Only known secret/file patterns in `sensitive-filter.service.ts` and `secret-scanner.service.ts` are excluded/redacted; custom credential formats outside those rules are not guaranteed redacted.
- Hybrid RAG retrieval and chunk search are complete in Part 6; conversational RAG synthesis belongs to Part 8.

## Verified Part 7 Inventory

### Shared Contracts, Environment & API

- `packages/shared/src/types/ai.ts` & `packages/shared/src/schemas/ai.schema.ts`: `AiProviderName`, `AiProviderHealthStatus`, `AiHealthSummaryPayload`, `aiHealthResponseSchema`.
- `server/src/config/env.ts` & `.env.example`: `AI_PRIMARY_PROVIDER`, `AI_FALLBACK_PROVIDER`, `AI_FALLBACK_ENABLED`, `AI_MAX_RETRIES`, `AI_RETRY_BASE_DELAY_MS`, `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash-lite`), `GEMINI_TIMEOUT_MS`, `OLLAMA_ENABLED` (`false` default), `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS`.
- `server/src/modules/ai/`: authenticated `GET /api/v1/ai/health` returning sanitized provider readiness without keys, URLs, prompts, or stack traces.
- `client/src/hooks/use-ai-health.ts`, `client/src/lib/api-client.ts`, `client/src/app/settings/page.tsx`: "AI Generation Providers" status panel for authenticated users.

### Provider Abstraction (`server/src/services/ai/`)

- `interfaces/ai-provider.interface.ts`: shared `AiProvider` contract (`generate`, `generateStructured`, `healthCheck`), `AiTokenUsage`, and `AiProviderTelemetry`.
- `providers/gemini.provider.ts`: official `@google/genai` (`GoogleGenAI`) integration supporting `generateContent`, `responseMimeType: "application/json"` + `responseJsonSchema`, `AbortSignal` + `httpOptions.timeout`, and `models.get` health checks.
- `providers/ollama.provider.ts`: optional Ollama REST (`/api/chat`, `/api/tags`) integration with missing-model detection, zero automatic downloads, and JSON schema `format` support.
- `factory/provider-factory.ts` & `services/ai-generation.service.ts`: configurable primary/fallback orchestration, bounded exponential backoff with jitter on retryable transient errors, strict non-retry/non-fallback on `AUTH_ERROR`, `INVALID_REQUEST`, `MALFORMED_OUTPUT`, and `UNSUPPORTED`, and secret-scrubbing telemetry.
- `utils/ai-error.ts`, `utils/retry.ts`, `utils/structured-output.ts`, `utils/token-usage.ts`: normalized `AiProviderError`, Zod-to-JSON-Schema (`z.toJSONSchema`) validation, and null-preserving token normalization.
- Part 6 `server/src/services/rag/` local MiniLM embeddings and Qdrant retrieval remain completely separate and unmodified.

### Part 7 Verification Summary

- `pnpm test` passes 14 test files / 62 tests (including `tests/ai-providers.test.ts` and `tests/ai-health-api.test.ts`, with `tests/setup.ts` clearing `GEMINI_API_KEY` and disabling Ollama so external credentials are never required).
- Optional live Gemini smoke test executed separately against `gemini-3.5-flash-lite`: `healthCheck()` (`healthy`, 443 ms), `generate()` (`GEMINI_SMOKE_OK`, 21 total tokens), and `generateStructured()` (`{ ok: true, status: "ready" }`, 28 total tokens) all succeeded.
- Real Ollama live inference was not run because Ollama is not running on the host (`OLLAMA_ENABLED=false`).

## Verified Part 8 Inventory

### Database, Shared Contracts & Configuration

- `server/prisma/schema.prisma` & migration `20261213130737_add_assistant_conversations`: `Conversation`, `ConversationMessage`, `MessageCitation`, `ConversationMessageRole`, `QuestionCategory` (`onDelete: Cascade` from `User` and `Repository`).
- `packages/shared/src/types/assistant.ts` & `packages/shared/src/schemas/assistant.schema.ts`: conversation, message, citation, and workflow Zod schemas/types.
- `server/src/config/env.ts` & `.env.example`: `ASSISTANT_MAX_CONTEXT_CHARS=14000`, `ASSISTANT_MAX_HISTORY_TURNS=6`, `ASSISTANT_MAX_RETRIEVAL_ATTEMPTS=2`, `ASSISTANT_MAX_EVIDENCE_ITEMS=14`.

### Agentic RAG Workflow (`server/src/services/assistant/`)

- Built on `@langchain/langgraph` (`^1.8.0`) `StateGraph(Annotation.Root)` in `graph/assistant-graph.ts`.
- Nodes: `classifyQuestion`, `planRetrieval`, `retrieveEvidence`, `evaluateEvidence`, `rewriteQuery`, `buildContext`, `generateAnswer`, `validateCitations`, `finalizeResponse`.
- Reuses Part 6 `searchRepositoryHybrid` (MiniLM + Qdrant + lexical), PostgreSQL `CodeSymbol`, `CodeDependency`, masked `ScanFinding`, and `sanitizeSourceTextForRag`, plus Part 7 `AiGenerationService` (`generateStructured`).
- Hardened against prompt injection (`escapeUntrustedDataTags`, `scrubSensitiveSecrets`, untrusted-data system instructions), enforces bounded context/history/retries, validates every `[E#]` and `path:line` citation server-side, and abstains cleanly when evidence is insufficient.

### Backend API & Frontend UI

- `server/src/modules/assistant/`: owner-scoped endpoints under `/api/v1/repositories/:id/assistant/conversations` supporting JSON (`201`) and SSE (`Accept: text/event-stream`, abort-safe, validated citations only).
- `client/src/app/repositories/[id]/assistant/page.tsx`, `client/src/features/assistant/repository-assistant-workspace.tsx`, `client/src/hooks/use-assistant.ts`, `client/src/lib/api-client.ts`, plus entry links from `repository-detail.tsx` and `rag-search-dashboard.tsx`.

### Part 8 Verification Summary

- `pnpm test`: 16 test files passed (including `tests/assistant-workflow.test.ts` and live Qdrant/MiniLM/PostgreSQL `tests/assistant-api-qdrant.test.ts`).
- Live Gemini (`gemini-3.5-flash-lite`) + Qdrant + MiniLM 4-question demonstration passed (auth flow, JWT generation/verification, module relationship, and out-of-scope Kubernetes/Stripe abstention).

## Verified Part 9 Inventory

### Database, Shared Contracts & Configuration

- `server/prisma/schema.prisma` & migration `20261213140034_add_code_review_and_patches`: `CodeReview`, `ReviewFinding`, `RefactoringRecommendation`, `ProposedPatch`, plus enums `CodeReviewScope`, `CodeReviewStatus`, `ReviewFindingCategory`, `ReviewFindingStatus`, `RefactorComplexityRisk`, `PatchValidationStatus` (`onDelete: Cascade` from `User` and `Repository`).
- `packages/shared/src/types/code-review.ts` & `packages/shared/src/schemas/code-review.schema.ts`: typed Zod contracts for scoped code reviews, findings triage, refactoring recommendations, non-applying proposed patches, and change impact analysis.
- `server/src/config/env.ts` & `.env.example`: `CODE_REVIEW_QUEUE_NAME="code-review"`, `CODE_REVIEW_WORKER_CONCURRENCY=1`, `CODE_REVIEW_MAX_FILES=12`, `CODE_REVIEW_BATCH_SIZE=3`.

### Services, Worker, Safety Guardrails & Impact Risk (`server/src/services/code-review/`)

- `services/code-review-processor.service.ts` + `queues/code-review.queue.ts` + `workers/code-review.worker.ts`: asynchronous BullMQ review processing across `REPOSITORY`, `FILE`, `DIRECTORY`, and `SYMBOL` scopes; pairs bounded secret-scrubbed code batches with AST symbols, dependencies, quality metrics, and masked `ScanFinding` records via Part 7 `AiGenerationService`; drops unverified file/line/excerpt claims and cleanly allows zero-finding reviews.
- `services/patch-generator.service.ts` & `utils/diff-and-patch.ts`: proposal-only patches (`applied: false`) with unified diff generation, sensitive-file blocking, path-containment and size bounds (`12,000` chars / `300` lines), SHA-256 disk drift staleness (`STALE`), and in-memory `web-tree-sitter` WASM syntax checks (`VALID` vs `SYNTAX_INVALID`) without touching disk files or executing repository code.
- `services/change-impact.service.ts`: reuses Part 4 `loadGraphInputs`, `analyzeDependencyGraph`, and `computeFileImpactFromGraph` to return direct/transitive dependents, related symbols, dependency cycles, security findings in affected modules, evidence-linked tests, and a deterministic `0..100` estimated change risk breakdown with explicit disclaimer.

### Backend API & Frontend UI

- `server/src/modules/code-review/`: owner-scoped endpoints under `/api/v1/repositories/:id/code-reviews`, `/findings/:findingId/status`, `/recommendations`, `/patches`, `/patches/:patchId/validate`, and `/impact-analysis`.
- `client/src/features/code-review/` (`code-review-dashboard.tsx`, `patch-viewer-panel.tsx`, `change-impact-panel.tsx`), `client/src/hooks/use-code-review.ts`, `client/src/lib/api-client.ts`, `/repositories/[id]/code-review`, `/code-review`, `/impact-analysis`, and entry actions in `repository-detail.tsx`.

### Part 9 Verification Summary

- `pnpm db:validate`, `node scripts/prisma-cli.mjs migrate status` (9 migrations, up to date), `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` — Passed.
- `pnpm test` — Passed: `18` test files, `74` tests (includes `tests/code-review-engine.test.ts` and `tests/code-review-api.test.ts`).
- Live Gemini (`gemini-3.5-flash-lite`) Part 9 smoke test — Passed: code review (`917` tokens, `2,654 ms`, `1` grounded finding, `1` recommendation), safe patch (`VALID`, `syntaxValid: true`, `applied: false`, `407` tokens), and deterministic change impact (`score: 9`, `LOW`).

## Verified Part 10 Inventory

### Database, Shared Contracts & Dependencies

- `server/prisma/schema.prisma` & migration `20261213145257_add_analytics_query_indexes`: added B-tree indexes `scan_findings(repository_id, created_at)` and `code_reviews(owner_id, created_at)` without introducing synthetic snapshot tables.
- Added `pdfkit` and `@types/pdfkit` to `@reposentinel/server` for pure-Node PDF report rendering.
- `packages/shared/src/types/analytics.ts`, `packages/shared/src/schemas/analytics.schema.ts`, and `packages/shared/src/types/navigation.ts`: added `Executive Dashboard` (`/dashboard`) nav config and typed Zod schemas for global overview, health breakdown, repository analytics/history, security & AI review analytics/trends, bounded `<= 365`-day date filters, and report requests.

### Backend Analytics & Reports (`server/src/modules/analytics/`, `server/src/modules/reports/`)

- `analytics.metrics.ts` & `analytics.queries.ts` & `analytics.service.ts`: batched `groupBy`/`aggregate` queries enforcing `ownerId`, separating Part 5 `ScanFinding` vs Part 9 `ReviewFinding` vs `CodeReview` session totals, returning `"Not enough data"` when analysis is insufficient, and rendering real timestamped buckets with explicit limitation disclosures.
- `reports.service.ts`, `report-pdf.service.ts`, `report-sanitizer.ts`: synchronous owner-scoped PDF & CSV exports excluding raw secrets/private source code, neutralizing CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`), escaping RFC-4180 quotes/commas/newlines, capping CSV exports at `500` rows, and sanitizing filenames.
- Mounted authenticated endpoints under `/api/v1/analytics/*`, `/api/v1/repositories/:id/analytics*`, and `/api/v1/reports/generate`.

### Frontend Experience

- `client/src/components/charts/analytics-charts.tsx`, `client/src/hooks/use-analytics.ts`, `client/src/lib/api-client.ts`.
- `/dashboard` (`executive-dashboard.tsx`), `/repositories/[id]/analytics` (`repository-analytics-dashboard.tsx`), `/security` (`security-hub-view.tsx` + `security-analytics-dashboard.tsx` + Part 5 `security-dashboard.tsx`), `/code-review/analytics` (`code-review-analytics-dashboard.tsx`), `/reports` (`reports-dashboard.tsx`), plus links from `repository-detail.tsx` and `code-review-dashboard.tsx`.

### Part 10 Verification Summary

- `pnpm db:validate`, `node scripts/prisma-cli.mjs migrate status` (`10` migrations, up to date), `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` — Passed.
- `pnpm test` — Passed: `20` test files, `82` tests (includes `tests/analytics-reports-unit.test.ts` and live PostgreSQL `tests/analytics-reports-api.test.ts` testing empty users, health formulas, date filters, IDOR 404s, PDF headers, formula injection sanitization, and secret scrubbing).

## Verified Part 11 Inventory

### Database, Shared Contracts & Security Foundations

- `server/prisma/schema.prisma` & migration `20261213155331_add_github_integration`: added `GitHubConnection`, `GitHubOAuthState`, `GitHubInstallation`, `GitHubRepoLink`, `GitHubWebhookDelivery` (`@unique deliveryId`), `GitHubPullRequest`, `GitHubPullRequestFile`, `GitHubPrAnalysis` (`@unique activeRevisionKey` preventing duplicate concurrent analysis per `(pullRequestId, headSha)`), plus 7 enums and cascade cleanup relations.
- `server/src/config/env.ts` & `.env.example`: configured `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS`, `GITHUB_TOKEN_KEY_VERSION`, and bounded PR limits (`GITHUB_PR_MAX_FILES=25`, `GITHUB_PR_MAX_PATCH_CHARS=12000`, `GITHUB_MAX_RESPONSE_BYTES=2097152`, `GITHUB_PR_WORKER_CONCURRENCY=1`).
- `packages/shared/src/types/github.ts` & `packages/shared/src/schemas/github.schema.ts`: typed shared contracts and Zod response schemas for GitHub overview, OAuth, accessible repositories, repo linking/sync, automation policies, PR files, analysis preview, and explicit publishing.

### Backend GitHub Services, Webhooks & PR Automation (`server/src/services/github/`, `server/src/modules/github/`)

- `token-crypto.service.ts` & `server/src/utils/logger.ts`: AES-256-GCM authenticated encryption with owner-bound AAD (`github-token:<userId>` / `github-oauth:<userId>`), multi-version key rotation support, SHA-256 hashed OAuth states, `S256` PKCE challenges, and secret/token redaction across logs and outputs.
- `github-app-jwt.ts`, `github-http.client.ts`, `github-oauth.service.ts`, `github-sync.service.ts`: RS256 GitHub App JWT signer, installation token caching, SSRF host/protocol allowlist (`api.github.com` / `github.com`, `redirect: "error"`), bounded responses/timeouts, bounded transient retries (`Retry-After` / `429` aware), OAuth + PKCE callback flow, accessible repository listing, repository metadata & branch sync, and owner-scoped automation policies.
- `github-pr.service.ts`, `github-pr-review.service.ts`, `github-publish.service.ts`, `server/src/services/code-review/services/code-review-processor.service.ts`: unified diff hunk parsing (`parseUnifiedDiffRightLines`), bounded PR file/content loading excluding `.env`/sensitive files, reuse of Part 9 `processCodeReviewJob` & Part 7 `AiGenerationService` + Part 4 AST + Part 6 RAG context, strict right-side diff line mapping rejecting off-diff findings into `rejectedFindings`, dry-run preview construction, live PR `head.sha` revalidation (`409 GITHUB_PR_STALE_HEAD`), duplicate inline comment filtering, and explicit review publishing.
- `webhook-verifier.service.ts`, `webhook-processor.service.ts`, `server/src/app.ts`, `server/src/queues/github-pr-review.queue.ts`, `server/src/workers/github-pr-review.worker.ts`: raw HTTP byte capture (`req.rawBody`), timing-safe HMAC SHA-256 verification (`X-Hub-Signature-256`), idempotent webhook delivery tracking (`pull_request`, `installation`, `installation_repositories`, `ping`), BullMQ `github-pr-review` worker (`concurrency=1`), and cleanup inside `deleteOwnedRepository`.

### Frontend UI & Documentation

- `client/src/features/github/github-connection-settings.tsx` (embedded in `client/src/app/settings/page.tsx`): handles OAuth PKCE callback completion, displays readiness badges without fake data, lists installations & sample accessible repositories, and supports disconnect.
- `client/src/features/github/repository-pull-requests-view.tsx` (`/repositories/[id]/pull-requests` + button from `repository-detail.tsx`): connects/syncs GitHub repos, manages automation & dry-run policies, lists PRs/changed files/diffs, triggers/cancels AI PR reviews, inspects mapped vs rejected findings, and previews/publishes with explicit confirmation.
- Documentation added/updated: `docs/development/github-integration.md`, `.env.example`, `README.md`, `docs/api/README.md`.

### Part 11 Verification Summary

- `pnpm db:validate`, `node scripts/prisma-cli.mjs migrate status` (`11` migrations, up to date), `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` — Passed.
- `pnpm test` — Passed: `23` test files, `94` tests (`82` Part 1–10 tests + `12` Part 11/12 tests across `tests/github-crypto-oauth.test.ts`, `tests/github-webhooks-pr-review.test.ts`, `tests/github-api-publish.test.ts`).
- Part 12 audit reports published: `docs/FINAL_AUDIT_REPORT.md`, `docs/SECURITY_AUDIT.md`, `docs/TESTING_REPORT.md`, `docs/DEPLOYMENT_GUIDE.md`, `docs/DEMO_GUIDE.md`.
- Live GitHub PR workflow — Ready in code (GitHub OAuth connection & App installation detected locally, `Piyush467/RepoSentinel` ingested); manual test PR creation & publish walkthrough documented in `docs/DEMO_GUIDE.md`.
