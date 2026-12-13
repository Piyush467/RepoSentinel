# RepoSentinel Project Status

> Last verified: 2026-12-13 (Part 6 verified; Part 7 not started)

## Phase Summary

| Phase  | Scope                                                                                                                                                                                                                                           | Status                          |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Part 1 | Monorepo (`client`, `server`, `packages/shared`), Express 5, Next.js 16, Docker Compose (PostgreSQL 16, Redis 7, Qdrant)                                                                                                                        | Complete                        |
| Part 2 | Cookie-based JWT + rotating refresh token authentication, RBAC, rate limiting                                                                                                                                                                   | Complete                        |
| Part 3 | Asynchronous repository ingestion (ZIP upload + public GitHub import), archive safety, file discovery                                                                                                                                           | Complete                        |
| Part 4 | Tree-sitter AST parsing (`web-tree-sitter` WASM), symbol extraction, dependency resolution, Tarjan SCC cycle detection, dependency graph & impact UI                                                                                            | Complete                        |
| Part 5 | Static security & quality intelligence (Semgrep CLI wrapper, masked secret scanner, OSV.dev lockfile CVEs, AST complexity/duplicate metrics, triage API & dashboards)                                                                           | Complete                        |
| Part 6 | Repository-aware RAG foundation (AST-aware chunking, sensitive-content filtering, local CPU `Xenova/all-MiniLM-L6-v2` 384-d embeddings, Qdrant vector storage, incremental indexing, RRF hybrid search, `/ai-assistant` & repository detail UI) | Complete & Verified             |
| Part 7 | Hybrid AI assistant / LLM reasoning layer (Gemini primary + Ollama fallback)                                                                                                                                                                    | Not Started (awaiting approval) |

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
- Hybrid RAG retrieval and chunk search are complete; LLM answer generation (Gemini / Ollama) is intentionally deferred to Part 7.
