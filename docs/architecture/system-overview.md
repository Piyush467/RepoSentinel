# System Architecture Overview

## 1. Purpose

RepoSentinel is a repository intelligence and software quality platform designed to analyze full source-codebases, construct dependency graphs, surface security and quality findings, and provide evidence-backed AI assistance.

- **Part 1:** Modular pnpm monorepo (`client`, `server`, `packages/shared`) and Docker Compose stack (PostgreSQL 16, Redis 7, Qdrant).
- **Part 2:** Cookie-based JWT + rotating refresh token authentication and RBAC foundation.
- **Part 3:** Asynchronous repository ingestion (ZIP upload + public GitHub import), hardened archive extraction, file discovery, and repository management UI.
- **Part 4:** Tree-sitter AST parsing (`web-tree-sitter` WASM), symbol & import/export extraction, deterministic dependency resolution, Tarjan SCC cycle detection, directed dependency graph & impact analysis, and interactive Code Intelligence UI.
- **Part 5:** Static analysis & security intelligence (local Semgrep CLI wrapper, deterministic masked secret detection, OSV.dev lockfile CVE scanning, AST complexity & duplicate code quality metrics, unified findings model, and Security/Quality dashboards).
- **Part 6:** Repository-aware RAG retrieval foundation (AST-aware code chunking, local CPU `Xenova/all-MiniLM-L6-v2` 384-d embeddings, shared Qdrant collection with repository filtering, incremental content-hash indexing, and RRF hybrid search).
- **Part 7:** Provider-independent AI generation abstraction (`@google/genai` Gemini primary + optional Ollama fallback, bounded jittered retries, Zod structured output validation, normalized error/token telemetry, and authenticated `GET /api/v1/ai/health`).
- **Part 8:** AI repository assistant & agentic RAG workflow (`@langchain/langgraph` bounded state graph, 11-category question classifier, AST + dependency + Qdrant hybrid retrieval, deterministic evidence evaluator with bounded query rewrite & abstention, prompt-injection-hardened context builder, strict server-side citation validator, SSE streaming, PostgreSQL `Conversation`/`ConversationMessage`/`MessageCitation` persistence, and `/repositories/:id/assistant` UI).
- **Part 9:** Evidence-grounded AI code review, refactoring recommendations, non-applying safe proposed patches (`ProposedPatch` with SHA-256 hash staleness & Tree-sitter WASM syntax validation), BullMQ `code-review` worker, transparent deterministic Change Impact Analysis risk scoring over Part 4 dependency graphs, and `/repositories/[id]/code-review` + `/impact-analysis` UI.
- **Part 10:** Global executive analytics (`/dashboard`), repository analytics (`/repositories/[id]/analytics`), cross-repo security analytics (`/security`), AI review analytics (`/code-review/analytics`), deterministic repository health scoring (`server/src/modules/analytics/`), and on-demand owner-scoped PDF (`pdfkit`) & formula-safe CSV reporting (`/reports`, `server/src/modules/reports/`).

## 2. High-Level Component Diagram

```text
┌─────────────────────────────┐        HTTP / Cookies      ┌─────────────────────────────┐
│   Next.js 16 Client (:3000) │ ─────────────────────────▶ │  Express 5 Server (:4000)   │
│  App Router + TanStack Query│                            │   /api/v1/* + Zod + Prisma  │
│  + React Flow Graph Canvas  │                            └──────┬──────────┬───────────┘
└──────────────┬──────────────┘                                   │          │
               │                                                  │          │ BullMQ (2 queues)
               │ workspace:*                                      ▼          ▼
┌──────────────▼──────────────┐                         ┌─────────────┐  ┌───────────────┐
│  @reposentinel/shared       │                         │ PostgreSQL  │  │ Redis 7 (:6379)│
│  Schemas & TypeScript Types │                         │ 16 (:5432)  │  │  noeviction   │
└─────────────────────────────┘                         └─────────────┘  └───────┬───────┘
                                                                                 │
                                                        ┌────────────────────────▼────────┐
                                                        │  BullMQ Ingestion Worker (c=2)  │
                                                        │  -> Auto-triggers CI Queue      │
                                                        ├─────────────────────────────────┤
                                                        │  BullMQ Code Intel Worker (c=1) │
                                                        │  Tree-sitter AST + Resolver +   │
                                                        │  Tarjan SCC Dependency Graph    │
                                                        └────────────────────────┬────────┘
                                                                                 │
                                                        ┌────────────────────────▼────────┐
                                                        │ Isolated Storage Root           │
                                                        │ REPOSITORY_STORAGE_PATH/repos/* │
                                                        └─────────────────────────────────┘
```

## 3. Ingestion Pipeline & Storage Layout

1. **Upload / Import Request:**
   - ZIP uploads stream via Multer into `${REPOSITORY_STORAGE_PATH}/_tmp/` (`MAX_UPLOAD_SIZE_MB`, ZIP magic-byte verification).
   - GitHub imports validate `https://github.com/owner/repo` (`.../tree/branch`) against SSRF rules.
2. **Queueing:** PostgreSQL creates `Repository` (`PENDING`) + `RepositoryIngestionJob`, and BullMQ enqueues the job on `INGESTION_QUEUE_NAME`.
3. **Worker Processing (`PENDING` → `DOWNLOADING` → `EXTRACTING` → `INDEXING_FILES` → `COMPLETED` / `FAILED`):**
   - Public GitHub archives fetch metadata and stream zipballs through an allowlisted HTTPS redirect handler.
   - `yauzl` streams entries directly to `${REPOSITORY_STORAGE_PATH}/repos/<repositoryId>/`, rejecting ZIP Slip, absolute paths, symlinks, encrypted entries, excessive file counts, and ZIP bombs.
   - `file-discovery.service.ts` ignores build/vendor/binary/lockfile paths, rejects null-byte/invalid-UTF-8 files, computes SHA-256 hashes & line counts, and writes `RepositoryFile` metadata + `Repository` language/size stats in PostgreSQL (never storing file contents in the database).
   - Temporary `.zip` archives in `_tmp/` are always removed in `finally`.

## 4. Database Models

- `User` (`users`), `RefreshToken` (`refresh_tokens`)
- `Repository` (`repositories`): source type (`ZIP` / `GITHUB`), branch, commit SHA, ingestion status, file/size/language statistics, `ownerId` relation.
- `RepositoryFile` (`repository_files`): `relativePath` (unique per `repositoryId`), `language`, `sizeBytes`, `sha256Hash`, `lineCount`, `isGenerated`, `isAnalyzable`.
- `RepositoryIngestionJob` (`repository_ingestion_jobs`): `bullJobId`, `status`, `attempts`, `errorMessage`, timestamps.
- `CodeIntelligenceRun` (`code_intelligence_runs`): `status` (`PENDING` → `DISCOVERING_FILES` → `PARSING` → `RESOLVING_DEPENDENCIES` → `BUILDING_GRAPH` → `COMPLETED` | `PARTIAL` | `FAILED`), `parserVersion`, scan/parse counts, dependency/cycle counts, serialized cycles JSON, timestamps.
- `CodeSymbol` (`code_symbols`): `name`, `qualifiedName`, `kind`, `language`, start/end line & column, `parentSymbolId` self-relation, `exported`, `isDefaultExport`, `signature`, `identityHash`.
- `CodeDependency` (`code_dependencies`): `sourceFileId`, nullable `targetFileId`, `rawSpecifier`, `importedNames`, `dependencyType`, `resolutionStatus`, source position, `identityHash`.
- `RepositoryScan` (`repository_scans`): `status` (`PENDING` → `RUNNING_SEMGREP` → `SCANNING_SECRETS` → `SCANNING_DEPENDENCIES` → `COMPUTING_QUALITY` → `COMPLETED` | `PARTIAL` | `FAILED`), `progress`, per-scanner statuses/errors, severity/category counts, `dependenciesScanned`, `qualityMetrics` JSON.
- `ScanFinding` (`scan_findings`): normalized finding record (`SEMGREP`, `SECRET_SCANNER`, `OSV`, `CODE_QUALITY`) with unique `(repositoryId, fingerprint)`, `maskedEvidence`, severity/confidence, remediation, and triage `status` (`OPEN`, `CONFIRMED`, `FIXED`, `IGNORED`).
- `FileQualityMetric` (`file_quality_metrics`): per-file AST complexity, function length, nesting depth, parameter counts, maintainability indicator, and duplicate counts.
- `CodeChunk` (`code_chunks`): chunk metadata (`fileId`, nullable `symbolId`, `qdrantPointId` deterministic UUID, `relativePath`, `language`, `qualifiedName`, `chunkType`, `startLine`, `endLine`, `contentHash`, `indexingStatus`) without duplicating complete source files.
- `EmbeddingIndex` (`embedding_indexes`): tracks per-repository model, dimensions, Qdrant collection name, chunk counts, and status.
- `IndexingRun` (`indexing_runs`): tracks BullMQ progress, embedded vs unchanged skipped chunks, stale vector removals, and duration.
- `Conversation` (`conversations`), `ConversationMessage` (`conversation_messages`), `MessageCitation` (`message_citations`): user- and repository-scoped assistant conversations with bounded history windows and validated structured citations (`onDelete: Cascade`).

## 5. Code Intelligence, Security & RAG Pipelines (Parts 4–6)

1. Automatically enqueued onto `CODE_INTELLIGENCE_QUEUE_NAME` when repository ingestion reaches `COMPLETED` (and manually triggerable via `POST /api/v1/repositories/:id/code-intelligence/analyze`).
2. `ast-parser.ts` parses analyzable files individually using `web-tree-sitter` WASM grammars (`javascript`, `typescript`, `tsx`, `python`) without loading the repository into memory and never executing imported code.
3. `symbols/` extractors capture nested scopes (`qualifiedName` + `parentSymbolId`), signatures, exports, imports, re-exports, and static dynamic imports while reporting syntax errors into `PARTIAL` status without fabricating symbols.
4. `dependency-resolver.ts` resolves internal imports deterministically (`INTERNAL_RESOLVED`) and classifies `EXTERNAL_PACKAGE`, `UNRESOLVED`, and `UNSUPPORTED` patterns.
5. `dependency-graph.service.ts` builds the directed `Source -> Imported` graph, computes degree metrics/orphans, runs Tarjan's Strongly Connected Components algorithm for cycle detection, and atomically replaces repository symbol/dependency rows inside a Prisma transaction.
6. Static security & quality scans run on dedicated BullMQ queue `SECURITY_ANALYSIS_QUEUE_NAME` (`concurrency=1`), combining Semgrep (`shell: false`), masked secret scanning, safe lockfile parsing + OSV.dev `/querybatch` lookups, and AST/text quality metrics while preserving triaged finding statuses across re-scans.
7. RAG indexing runs on BullMQ queue `RAG_QUEUE_NAME` (`concurrency=1`): loads AST symbols, filters sensitive files/lines, splits symbols with line overlap, skips unchanged chunks by `contentHash`, generates local 384-d vectors in batches of `EMBEDDING_BATCH_SIZE`, upserts into shared Qdrant collection `reposentinel_chunks`, and prunes stale vectors/chunks. Hybrid search fuses Qdrant cosine similarity with lexical identifier matching via RRF ($k=60$).
