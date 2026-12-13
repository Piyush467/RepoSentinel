# RepoSentinel Development Log

## 2026-12-12 — Parts 1–6 Implementation Baseline

- Initialized monorepo commit `0d4e4ea` covering Parts 1 through 6:
  - Foundation monorepo (`client`, `server`, `packages/shared`) and Docker Compose (`postgres:16-alpine`, `redis:7-alpine`, `qdrant/qdrant:latest`).
  - Cookie-based JWT + refresh token rotation authentication.
  - Repository ingestion (ZIP upload + public GitHub import) with archive security checks and file discovery.
  - Code intelligence (`web-tree-sitter` WASM AST parsing, symbol extraction, dependency resolution, Tarjan SCC cycles, React Flow graph).
  - Security & quality analysis (Semgrep wrapper, masked secret scanner, OSV.dev lockfile CVEs, AST quality metrics).
  - Part 6 RAG foundation: Prisma migration `20261212123205_add_rag_indexing`, AST-aware chunker, sensitive-content filter, local `Xenova/all-MiniLM-L6-v2` embeddings with IPv4-first/HTTPS fetch (`ipv4SafeFetch`), Qdrant vector store, BullMQ indexing worker (`concurrency=1`), RAG REST endpoints, repository delete Qdrant cleanup, `/ai-assistant` & repository detail UI, unit/API/live-Qdrant tests, and updated `README.md` and `docs/` guides.

## 2026-12-13 — Part 6 Independent Verification & Sign-Off Checks

### Environment & Migration Checks

- Verified Docker services running and healthy: `reposentinel-postgres`, `reposentinel-redis`, `reposentinel-qdrant`.
- Ran `pnpm db:validate` and `node scripts/prisma-cli.mjs migrate status` (in `server/`): 7 migrations found in `prisma/migrations/`, schema up to date.
- Confirmed `storage/models/Xenova/all-MiniLM-L6-v2/` contains `config.json`, `tokenizer.json`, `tokenizer_config.json`, and `onnx/model_quantized.onnx`.

### Static Analysis, Build & Test Suite

- `pnpm format:check`: passed across all workspace files.
- `pnpm typecheck`: passed across `@reposentinel/shared`, `@reposentinel/server`, and `@reposentinel/client`.
- `pnpm lint`: passed across `@reposentinel/shared`, `@reposentinel/client`, and `@reposentinel/server`.
- `pnpm build`: passed (`tsc` for `shared` and `server`; `next build` for `client`).
- `pnpm test`: passed against `reposentinel_test`, Redis, and Qdrant — 12 test files, 52 tests passed, including `tests/rag-live-qdrant.test.ts`, `tests/rag-chunking-retrieval.test.ts`, and `tests/rag-api-indexing.test.ts`.

### Live Model Download, CPU Inference & End-to-End Qdrant Verification

- Verified fresh download and load of `Xenova/all-MiniLM-L6-v2` (`dtype: "q8"`, `device: "cpu"`) into `/tmp/minilm-fresh-verify` (deleted after test): completed in 28,698 ms via `ipv4SafeFetch`, produced 384-dimensional unit-norm (`1.000000`) embeddings, with cosine similarity `0.6666` for matching JWT verification code vs `0.0816` for unrelated tax code.
- Executed a real end-to-end integration run against Express API + BullMQ workers + PostgreSQL (`reposentinel_test`) + real Qdrant (`reposentinel_chunks_test`, deleted after test) + real `LocalTransformersEmbeddingProvider`:
  - Indexed two repositories owned by separate users (`POST /api/v1/repositories/:id/indexing` -> `202`, `COMPLETED`).
  - Verified `GET /api/v1/repositories/:id/indexing/health` reported `embeddingModelReady: true`, `qdrantReachable: true`, `qdrantVectorDimensions: 384`.
  - Verified `POST /api/v1/repositories/:id/search` returned `HYBRID` RRF hit (`combinedScore: 1`, `semanticScore: 0.5276`, `lexicalScore: 0.5417`) with accurate `relativePath: "src/auth/tokens.ts"` and `startLine: 5`, `endLine: 8`.
  - Verified `.env` exclusion and inline PAT redaction in both `/chunks` and `/search` responses.
  - Verified IDOR protection (`404` for non-owner search) and Qdrant repository-scoped filtering (`0` cross-repo results).
  - Verified incremental re-indexing (`0` embedded, `3` skipped on unchanged run) and stale chunk cleanup (`1` stale chunk removed from PostgreSQL & Qdrant when `src/billing/tax.ts` was removed, status `PARTIAL`).
  - Verified `DELETE /api/v1/repositories/:id` removed all Qdrant points (`2 -> 0`) and cascaded PostgreSQL records.

### Documentation Updates

- Added `docs/PROJECT_STATUS.md` and `docs/DEVELOPMENT_LOG.md` documenting the verified Part 6 state.

## 2026-12-13 — Part 7: AI Provider Integration & LLM Abstraction

### Implementation

- Installed `@google/genai` (`^3.9.0`) in `@reposentinel/server`.
- Added shared AI health contracts (`packages/shared/src/types/ai.ts`, `packages/shared/src/schemas/ai.schema.ts`).
- Extended `server/src/config/env.ts` and `.env.example` with `AI_FALLBACK_ENABLED`, `AI_MAX_RETRIES`, `AI_RETRY_BASE_DELAY_MS`, `GEMINI_TIMEOUT_MS`, `OLLAMA_ENABLED` (`false` default), and `OLLAMA_TIMEOUT_MS`, and updated default `GEMINI_MODEL` to `gemini-3.5-flash-lite` after live API discovery showed `gemini-2.5-flash` returning `404 NOT_FOUND` on `generateContent` for new API keys.
- Implemented `server/src/services/ai/`:
  - `GeminiProvider` using `@google/genai` (`generateContent`, `responseJsonSchema`, `models.get`, timeout + abort signals).
  - `OllamaProvider` using `/api/chat` and `/api/tags` with no automatic model downloads.
  - `AiGenerationService` & `createAiProviderRegistry` handling bounded jittered retries, eligible fallback, Zod structured validation (`z.toJSONSchema`), normalized `AiProviderError` classification, null-preserving token usage, and secret-scrubbed telemetry.
- Added authenticated `GET /api/v1/ai/health` (`server/src/modules/ai/`) and the "AI Generation Providers" card in `client/src/app/settings/page.tsx`.
- Left Part 6 `server/src/services/rag/` embeddings and Qdrant retrieval untouched.

### Verification

- Added `server/tests/ai-providers.test.ts` (mocked Gemini/Ollama unit & orchestration suite) and `server/tests/ai-health-api.test.ts` (authenticated `/api/v1/ai/health` test); isolated `server/tests/setup.ts` (`GEMINI_API_KEY=""`, `OLLAMA_ENABLED="false"`).
- Executed optional live Gemini smoke test with `gemini-3.5-flash-lite`: `healthCheck` (`443 ms`), `generate` (`GEMINI_SMOKE_OK`, 14 in / 7 out tokens), and `generateStructured` (`{ ok: true, status: "ready" }`, 17 in / 11 out tokens) passed.
- Verified `pnpm format && pnpm format:check`, `pnpm db:validate`, `prisma migrate status`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, and `pnpm test` (`14` files, `62` tests passed).
- Updated `README.md`, `docs/architecture/ai-providers.md`, `docs/architecture/system-overview.md`, `docs/architecture/technical-decisions.md`, `docs/api/README.md`, `docs/development/local-setup.md`, `docs/PROJECT_STATUS.md`, and `docs/DEVELOPMENT_LOG.md`.
- Part 8 has not been started and awaits explicit user approval.

## 2026-12-13 — Part 8: AI Repository Assistant & Agentic RAG Workflow

### Implementation

- Installed `@langchain/langgraph` (`1.8.0`) and `@langchain/core` in `@reposentinel/server` after verifying Node v22 ESM, TypeScript `NodeNext`, and Zod v4 compatibility.
- Added Prisma migration `20261213130737_add_assistant_conversations` (`Conversation`, `ConversationMessage`, `MessageCitation`, `ConversationMessageRole`, `QuestionCategory`) with cascade deletion on repository/user removal.
- Added shared assistant contracts (`packages/shared/src/types/assistant.ts`, `packages/shared/src/schemas/assistant.schema.ts`) and bounded env defaults (`ASSISTANT_MAX_CONTEXT_CHARS`, `ASSISTANT_MAX_HISTORY_TURNS`, `ASSISTANT_MAX_RETRIEVAL_ATTEMPTS`, `ASSISTANT_MAX_EVIDENCE_ITEMS`).
- Implemented the LangGraph.js workflow in `server/src/services/assistant/`:
  - 11-category question classifier (`question-classifier.ts`), multi-query/AST/dependency/security planner (`query-planner.ts`), Part 6 + AST + dependency + masked-finding retriever (`repository-retriever.ts`).
  - Deterministic evidence evaluator (`evidence-evaluator.ts`) + bounded query rewriter (`query-rewriter.ts`) preventing out-of-scope hallucinations via keyword grounding and file/symbol existence checks.
  - Prompt-injection-hardened context builder (`context-builder.ts`) with `scrubSensitiveSecrets` (untruncated secret scrubbing) and XML tag escaping.
  - Structured answer generator (`answer-generator.ts`) via Part 7 `AiGenerationService` and deterministic citation validator (`citation-validator.ts`) with 1 bounded repair pass and abstention fallback (`finalize-response.ts`).
- Implemented owner-scoped `/api/v1/repositories/:id/assistant/conversations` CRUD + SSE/JSON message generation (`server/src/modules/assistant/`) and `/repositories/[id]/assistant` UI (`client/src/features/assistant/repository-assistant-workspace.tsx`) with entry points on repository detail and `/ai-assistant`.

### Verification

- Added `server/tests/assistant-workflow.test.ts` (unit/workflow tests) and `server/tests/assistant-api-qdrant.test.ts` (live local Qdrant + MiniLM + PostgreSQL + BullMQ + SSE + bounded history + IDOR + cascade delete integration test).
- Executed live end-to-end Gemini (`gemini-3.5-flash-lite`) + Qdrant + MiniLM 4-question demonstration covering authentication flow, JWT generation/verification, module relationship (`src/auth/login.ts` -> `src/auth/jwt.ts`), prompt-injection resistance, and Kubernetes/Stripe out-of-scope abstention.
- Part 9 has not been started and awaits explicit user approval.
