# RepoSentinel API Reference (v1)

Base URL (local development): `http://localhost:4000/api/v1`

All responses use a consistent JSON envelope (`status: "success"` or `status: "error"`). Authentication uses HTTP-only cookies (`rs_access_token` and `rs_refresh_token`) with `credentials: "include"` on cross-origin browser requests.

---

## Health Check

### `GET /api/v1/health`

Reports API liveness, runtime metadata, and PostgreSQL connectivity status (`SELECT 1` via Prisma).

#### Response (`200 OK` when database is connected, `503 Service Unavailable` when degraded)

```json
{
  "status": "success",
  "data": {
    "status": "ok",
    "application": "RepoSentinel API",
    "version": "0.1.0",
    "environment": "development",
    "timestamp": "2026-12-12T09:30:00.000Z",
    "uptimeSeconds": 12,
    "services": {
      "database": "connected"
    }
  },
  "timestamp": "2026-12-12T09:30:00.000Z"
}
```

---

## Authentication (`/api/v1/auth`)

### `POST /api/v1/auth/register`

Creates a new `USER` account, hashes the password with `bcryptjs`, persists a hashed refresh token, and sets `rs_access_token` (15m) and `rs_refresh_token` (7d) HTTP-only cookies. Rate-limited.

### `POST /api/v1/auth/login`

Authenticates an active user by normalized email and password, sets HTTP-only cookies, and updates `lastLoginAt`. Rate-limited.

### `POST /api/v1/auth/refresh`

Rotates the `rs_refresh_token` cookie and revokes the entire token family if reuse is detected.

### `POST /api/v1/auth/logout`

Revokes the presented refresh token in PostgreSQL (if present) and clears both auth cookies.

### `GET /api/v1/auth/me` (Protected)

Returns the currently authenticated user's public profile (`id`, `email`, `name`, `role`, timestamps).

### `POST /api/v1/auth/change-password` (Protected)

Verifies `currentPassword`, rotates password hash, increments `tokenVersion`, revokes all existing refresh tokens, and issues fresh session cookies.

---

## Repositories (`/api/v1/repositories`)

All repository endpoints require authentication (`authenticate` middleware) and enforce strict user ownership (`ownerId = req.user.id`). Local filesystem `storagePath` values are never returned.

### `POST /api/v1/repositories/upload`

Uploads a `.zip` repository archive (`multipart/form-data`, field name `archive`, optional `name` and `description`), validates ZIP magic bytes and size limit (`MAX_UPLOAD_SIZE_MB`), and enqueues asynchronous BullMQ ingestion.

**Response (`202 Accepted`)**

```json
{
  "status": "success",
  "data": {
    "repository": {
      "id": "cmxk...",
      "name": "sample-project",
      "fullName": "zip/sample-project",
      "sourceType": "ZIP",
      "defaultBranch": "main",
      "status": "PENDING",
      "totalFiles": 0,
      "eligibleFiles": 0,
      "languageStats": {},
      "latestJob": {
        "id": "cmxk...",
        "sourceType": "ZIP",
        "status": "PENDING",
        "attempts": 0
      }
    }
  },
  "timestamp": "2026-12-12T11:10:00.000Z"
}
```

**Errors:** `400 MISSING_ARCHIVE_FILE`, `400 INVALID_ARCHIVE`, `400 INVALID_ARCHIVE_TYPE`, `413 ARCHIVE_TOO_LARGE`, `503 INGESTION_QUEUE_UNAVAILABLE`

---

### `POST /api/v1/repositories/github`

Queues import of a public HTTPS GitHub repository (`https://github.com/owner/repo` or `https://github.com/owner/repo/tree/branch`).

**Request Body**

```json
{
  "githubUrl": "https://github.com/octocat/Hello-World",
  "name": "Hello-World",
  "description": "Optional summary"
}
```

**Response (`202 Accepted`)** — same `repository` detail envelope as `/upload`.

**Errors:** `400 VALIDATION_ERROR`, `409 REPOSITORY_ALREADY_EXISTS`, `503 INGESTION_QUEUE_UNAVAILABLE`

---

### `GET /api/v1/repositories`

Lists all repositories belonging to the authenticated user, ordered newest first.

**Response (`200 OK`)** — `{ status: "success", data: { repositories: RepositorySummary[] }, timestamp }`

---

### `GET /api/v1/repositories/:id`

Returns full repository metadata, language distribution, statistics, and latest ingestion job for an owned repository.

**Errors:** `404 REPOSITORY_NOT_FOUND` (when missing or owned by another user)

---

### `GET /api/v1/repositories/:id/status`

Returns lightweight ingestion progress (`PENDING | DOWNLOADING | EXTRACTING | INDEXING_FILES | COMPLETED | FAILED`), file/size counters, and `latestJob` metadata.

---

### `GET /api/v1/repositories/:id/files`

Returns paginated discovered file metadata (`RepositoryFileItem[]`) without file contents.

**Query Parameters**

- `page` (default `1`)
- `limit` (`1..100`, default `50`)
- `language` (optional exact language name, e.g. `TypeScript`)
- `search` (optional case-insensitive `relativePath` substring)
- `analyzableOnly` (optional `true` / `false`)

---

### `POST /api/v1/repositories/:id/retry`

Retries a `FAILED` GitHub repository import (`202 Accepted`). Failed ZIP uploads return `400 ZIP_RETRY_REQUIRES_REUPLOAD` because temporary upload archives are removed after processing.

---

### `DELETE /api/v1/repositories/:id`

Deletes the owned repository, cascades `RepositoryFile` and `RepositoryIngestionJob` records in PostgreSQL, and safely removes its isolated storage directory from disk (`{ deleted: true, id }`).

---

## Code Intelligence Endpoints (Authenticated, Owner-Scoped)

> **Dependency Graph Direction Convention:** All dependency graph edges and impact calculations use **`Source module -> Imported module`** (`sourceFileId -> targetFileId`, `direction: "SOURCE_TO_IMPORTED_MODULE"`). Consequently, for a target file `X`, _dependents_ are files with incoming paths reaching `X` (files that break when `X` changes), while _dependencies_ are files reachable outgoing from `X`.

### `GET /api/v1/repositories/:id/code-intelligence`

Returns the latest `CodeIntelligenceRun` summary, supported-file totals, language breakdown, and top incoming/outgoing dependency degree stats (`hasAnalysis: false` when not yet analyzed).

---

### `GET /api/v1/repositories/:id/code-intelligence/status`

Returns `{ repositoryId, latestRun }` for lightweight polling during active analysis (`PENDING | DISCOVERING_FILES | PARSING | RESOLVING_DEPENDENCIES | BUILDING_GRAPH | COMPLETED | PARTIAL | FAILED`).

---

### `POST /api/v1/repositories/:id/code-intelligence/analyze`

Queues an idempotent code intelligence run for an already `COMPLETED` repository (`202 Accepted` with `{ run }`, or `200 OK` if an analysis run is already active). Returns `400 REPOSITORY_NOT_READY` if repository ingestion has not completed.

---

### `GET /api/v1/repositories/:id/symbols`

Returns paginated AST-extracted `CodeSymbol` records (never returning full file contents or filesystem paths).

**Query Parameters**

- `page` (default `1`), `limit` (`1..100`, default `50`)
- `language` (optional exact language string, e.g. `TypeScript`, `JavaScript`, `Python`)
- `kind` (`FUNCTION | ARROW_FUNCTION | CLASS | METHOD | CONSTRUCTOR | INTERFACE | TYPE_ALIAS | ENUM | VARIABLE | EXPORT | IMPORT`)
- `exportedOnly` (optional `true` / `false`)
- `filePath` (optional substring match on file path)
- `search` (optional case-insensitive match on `name` or `qualifiedName`)

---

### `GET /api/v1/repositories/:id/symbols/:symbolId`

Returns detailed metadata for a single owned `CodeSymbol`.

---

### `GET /api/v1/repositories/:id/files/:fileId/symbols`

Returns file metadata (no disk path or raw file contents), symbols declared in that file, outgoing `dependencies`, and internal `directDependents`.

---

### `GET /api/v1/repositories/:id/dependencies`

Returns paginated import/re-export dependency records (`CodeDependencyItem[]`).

**Query Parameters**

- `page` (default `1`), `limit` (`1..100`, default `50`)
- `resolutionStatus` (`INTERNAL_RESOLVED | EXTERNAL_PACKAGE | UNRESOLVED | UNSUPPORTED`)
- `dependencyType` (`STATIC_IMPORT | DYNAMIC_IMPORT | RE_EXPORT | PYTHON_IMPORT | PYTHON_FROM_IMPORT`)
- `sourcePath` (optional substring filter)
- `search` (optional search on `rawSpecifier`, `sourcePath`, or `targetPath`)

---

### `GET /api/v1/repositories/:id/dependencies/graph`

Returns directed internal dependency graph `nodes` and `edges` (`maxNodes` query param `10..250`, default `120`; truncates prioritizing highest-degree and cyclic modules when repositories exceed `maxNodes`).

---

### `GET /api/v1/repositories/:id/dependencies/cycles`

Returns strongly connected circular dependency components detected via Tarjan's algorithm (`cycleCount`, `cycles`).

---

### `GET /api/v1/repositories/:id/dependencies/impact/:fileId`

Computes BFS reachability in both directions (`SOURCE_TO_IMPORTED_MODULE`) for a file inside the repository:

- `directDependents` (`depth === 1`) and `transitiveDependents` (all modules importing this file directly or transitively)
- `directDependencies` (`depth === 1`) and `transitiveDependencies` (all internal modules imported directly or transitively)

---

## Static Analysis & Security Endpoints (Authenticated, Owner-Scoped)

> **Security Guarantee:** All secret findings are masked (`maskedEvidence`) before persistence. Raw secrets are never stored in PostgreSQL, written to logs, or returned by any API response. Failed/unavailable scanners set explicit `PARTIAL` or `FAILED` stage statuses and are never reported as zero findings.

### `POST /api/v1/repositories/:id/scans`

Triggers an asynchronous multi-stage scan (Semgrep SAST, Secret Scanner, OSV.dev lockfile CVEs, Code Quality metrics) onto BullMQ (`202 Accepted` for a new scan, or `200 OK` if a scan is already active). Returns `400 REPOSITORY_NOT_READY` if repository ingestion has not completed.

---

### `GET /api/v1/repositories/:id/scans`

Lists recent `RepositoryScan` runs (up to 25 newest runs) for the owned repository.

---

### `GET /api/v1/repositories/:id/scans/:scanId`

Returns scan progress (`0..100`), `currentStage`, per-scanner stage statuses (`PENDING | COMPLETED | SKIPPED_UNAVAILABLE | FAILED`), `scannerErrors`, severity/category counts, and `qualityMetrics` rollup.

---

### `GET /api/v1/repositories/:id/findings`

Returns paginated, normalized findings across all scanners (`SEMGREP`, `SECRET_SCANNER`, `OSV`, `CODE_QUALITY`).

**Query Parameters**

- `page` (default `1`), `limit` (`1..100`, default `50`)
- `category` (`SECURITY | SECRET | DEPENDENCY_VULNERABILITY | CODE_QUALITY`)
- `severity` (`CRITICAL | HIGH | MEDIUM | LOW | INFO`)
- `status` (`OPEN | CONFIRMED | FIXED | IGNORED`)
- `tool` (`SEMGREP | SECRET_SCANNER | OSV | CODE_QUALITY`)
- `filePath` (optional substring filter)
- `search` (optional case-insensitive match on title, description, `ruleId`, or `relativePath`)

---

### `GET /api/v1/repositories/:id/findings/:findingId`

Returns detailed metadata (rule ID, location, masked evidence, remediation, OSV CVE/fixed version/references when applicable) for a single owned finding.

---

### `PATCH /api/v1/repositories/:id/findings/:findingId/status`

Updates finding triage status (`{ status: "OPEN" | "CONFIRMED" | "FIXED" | "IGNORED" }`). User-triaged statuses (`CONFIRMED`, `FIXED`, `IGNORED`) are preserved by `(repositoryId, fingerprint)` deduplication across subsequent re-scans.

---

### `GET /api/v1/repositories/:id/security/summary`

Returns latest scan overview alongside active finding counts grouped by severity, category, and triage status.

---

### `GET /api/v1/repositories/:id/quality/summary`

Returns latest `qualityMetrics` rollup (documented AST complexity formulas, thresholds, normalized duplicate candidates) and top `FileQualityMetric` hotspot files ordered by cyclomatic complexity and function length.

---

## RAG Indexing & Hybrid Search Endpoints (Authenticated, Owner-Scoped)

> **Evidence Guarantee:** Search results return verified relative file paths, line ranges (`startLine`–`endLine`), `contentHash`, and sanitized source snippets checked against active PostgreSQL `CodeChunk` records and repository storage. Sensitive files (`.env`, private keys, credential files) are excluded and inline secret lines are redacted. Raw embedding vectors are never exposed.

### `POST /api/v1/repositories/:id/indexing`

Queues an incremental AST-aware chunking, local embedding (`Xenova/all-MiniLM-L6-v2`, 384-d), and Qdrant upsert job (`202 Accepted`, or `200 OK` if an indexing run is already active).

---

### `GET /api/v1/repositories/:id/indexing`

Returns `EmbeddingIndex` metadata, `latestRun` progress (`PENDING | CHUNKING | EMBEDDING | UPSERTING_VECTORS | CLEANING_STALE | COMPLETED | PARTIAL | FAILED`), and `recentRuns` history.

---

### `POST /api/v1/repositories/:id/search`

Executes hybrid semantic (Qdrant Cosine) + lexical (PostgreSQL identifier/path + on-disk line verification) retrieval fused with Reciprocal Rank Fusion (RRF, $k=60$).

**Request Body**

```json
{
  "query": "verify access token JWT expiration",
  "topK": 10,
  "language": "TypeScript",
  "minScore": 0.2
}
```

**Response (`200 OK`)** — returns `results` ranked by RRF `combinedScore` with exact `relativePath`, `startLine`, `endLine`, `symbolName`, `retrievalMethod` (`HYBRID | SEMANTIC | LEXICAL`), and explicit `semanticAvailable` / `semanticError` status if Qdrant or the local model is unavailable.

---

### `GET /api/v1/repositories/:id/chunks`

Returns paginated `CodeChunk` metadata (`page`, `limit`, `language`, `chunkType`, `indexingStatus`, `search`) for inspection and debugging.

---

### `GET /api/v1/repositories/:id/indexing/health`

Returns local embedding model initialization status (`EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`) and live Qdrant collection health (`qdrantReachable`, `qdrantCollectionExists`, `qdrantVectorDimensions`, `qdrantPointCount`).

---

## AI Provider Health Endpoint (Authenticated)

### `GET /api/v1/ai/health`

Returns sanitized readiness metadata for configured LLM generation providers (`gemini`, `ollama`), including `primaryProvider`, `fallbackProvider`, `fallbackEnabled`, `overallStatus` (`ready | degraded | unavailable`), per-provider `status` (`healthy | unconfigured | disabled | unavailable | degraded`), `modelName`, `reachable`, `modelAvailable`, and `latencyMs`.

> **Security Guarantee:** Requires a valid authenticated session cookie (`401` otherwise). Never returns API keys, credentials, base URLs, raw prompts, or stack traces.

---

## Repository Assistant Endpoints (Authenticated, Owner-Scoped, Part 8)

> **Evidence & Security Guarantee:** Every assistant message runs through the bounded LangGraph.js RAG workflow (`classifyQuestion` -> `planRetrieval` -> `retrieveEvidence` -> `evaluateEvidence` -> `buildContext` -> `generateAnswer` -> `validateCitations` -> `finalizeResponse`). Citations are resolved deterministically server-side from verified repository chunks/files; ungrounded citations or out-of-scope questions trigger repair or honest abstention (`abstained: true`).

### `POST /api/v1/repositories/:id/assistant/conversations`

Creates a new owner-scoped assistant conversation for a `COMPLETED` repository (`201 Created`). Accepts optional `{ title }`.

---

### `GET /api/v1/repositories/:id/assistant/conversations`

Lists up to 50 recent conversations owned by the authenticated user for `:id` (`200 OK`).

---

### `GET /api/v1/repositories/:id/assistant/conversations/:conversationId`

Returns conversation metadata, ordered `ConversationMessage` history, and validated `MessageCitation` items (`200 OK`, or `404` for non-owned/wrong-repository IDs).

---

### `DELETE /api/v1/repositories/:id/assistant/conversations/:conversationId`

Deletes the owned conversation and cascades its messages and citations (`200 OK`).

---

### `POST /api/v1/repositories/:id/assistant/conversations/:conversationId/messages`

Submits `{ content }` (`1..2000` chars) against a bounded conversation history window (`ASSISTANT_MAX_HISTORY_TURNS`).

- **JSON mode (`Accept: application/json`):** Returns `201 Created` with `{ conversation, userMessage, assistantMessage, workflow }`.
- **SSE streaming mode (`Accept: text/event-stream` or `?stream=true`):** Streams `event: status` workflow stage updates, followed by `event: message` (emitted **only after** citation validation and PostgreSQL persistence) and `event: done`, aborting cleanly if the client disconnects.

---

## AI Code Review, Safe Patches & Change Impact Endpoints (Authenticated, Owner-Scoped, Part 9)

> **Safety & Evidence Guarantee:** Code reviews are queued onto BullMQ (`CODE_REVIEW_QUEUE_NAME`, concurrency `1`), review bounded file batches, verify every finding/recommendation line range against disk files, and allow zero findings cleanly. Proposed patches are **proposal-only (`applied: false`)**, never modify imported files on disk, never execute code/scripts, run Tree-sitter WASM syntax verification in memory, and automatically mark themselves `STALE` if source file hashes change.

### `POST /api/v1/repositories/:id/code-reviews`

Queues an AI code review (`202 Accepted`) for a `COMPLETED` repository. Supports `scope`: `REPOSITORY`, `FILE` (`targetFileId`), `DIRECTORY` (`targetPath`), or `SYMBOL` (`targetSymbolId`).

### `GET /api/v1/repositories/:id/code-reviews`

Returns paginated review history for `:id` (`200 OK`, preserving past reviews when re-running).

### `GET /api/v1/repositories/:id/code-reviews/:reviewId`

Returns full review summary, grounded `findings`, `recommendations`, and `patches` (`200 OK`, `404` across non-owned repos/users).

### `POST /api/v1/repositories/:id/code-reviews/:reviewId/cancel`

Cancels an active `QUEUED` or `RUNNING` review (`200 OK` with `CANCELLED` status).

### `GET /api/v1/repositories/:id/code-reviews/:reviewId/findings`

Lists paginated findings filtered by `severity`, `category`, `status`, and `search`.

### `PATCH /api/v1/repositories/:id/code-reviews/:reviewId/findings/:findingId/status`

Updates finding triage status (`OPEN`, `ACCEPTED`, `DISMISSED`, `RESOLVED`).

### `GET /api/v1/repositories/:id/code-reviews/:reviewId/recommendations`

Lists paginated refactoring recommendations (`estimatedComplexity`, `riskLevel`, affected files/symbols).

### `POST /api/v1/repositories/:id/code-reviews/:reviewId/patches`

Generates a proposal-only patch (`201 Created`) for `{ findingId }` or `{ recommendationId }`, generating unified diff and Tree-sitter syntax validation (`applied: false`).

### `GET /api/v1/repositories/:id/patches/:patchId`

Fetches patch details (`200 OK`), dynamically re-verifying file hash on disk and marking `STALE` if modified or deleted.

### `POST /api/v1/repositories/:id/patches/:patchId/validate`

Re-runs safe hash, path containment, secret, diff structure, and Tree-sitter WASM syntax validation (`200 OK`).

### `POST /api/v1/repositories/:id/impact-analysis`

Computes Part 4 dependency-graph blast radius (`directDependents`, `transitiveDependents`, `cyclesInvolvingTarget`, `affectedSecurityFindings`, evidence-linked `relevantTestFiles`) and transparent deterministic `impactRisk` (`0..100` score + itemized factor breakdown + disclaimer) for `{ fileId, symbolId? }`.

---

## Global, Repository, Security & AI Review Analytics (Authenticated, Owner-Scoped, Part 10)

> **Data Integrity Guarantee:** All analytics are derived strictly from persisted PostgreSQL records scoped to `req.user.id`. Static `ScanFinding` metrics (Part 5) and AI `ReviewFinding` metrics (Part 9) are never merged. Date filters validate ISO dates, reject `from > to`, and bound spans to `<= 365` days.

### `GET /api/v1/analytics/overview`

Returns top-level executive KPIs (distinguishing unique open/resolved `ScanFinding`s, `CodeReview` sessions, historical `ReviewFinding` rows, and latest-completed-review open findings), repository health distribution, repositories requiring attention, recent findings/reviews/activity, and latest pipeline statuses.

### `GET /api/v1/analytics/repository-health`

Returns deterministic `0..100` health scores across owned repositories (`Security Posture 35%`, `Code Quality 25%`, `Architecture Hygiene 20%`, `Latest AI Review Posture 20%`), re-normalized across available domains or returning `"Not enough data"` when ingestion is incomplete or no analysis domain has completed.

### `GET /api/v1/analytics/activity`

Returns real persisted timeline events (`limit` `1..50`, default `20`) across repository ingestion, code intelligence, security scans, RAG indexing, and AI code reviews.

### `GET /api/v1/repositories/:id/analytics` & `GET /api/v1/repositories/:id/analytics/history`

Returns single-repository composition, language/extension breakdown, RAG chunks, AST symbols/dependencies/most-connected files, quality complexity distribution/hotspots, security/review summaries, health breakdown, explicit unavailable metrics disclosure (no fabricated coverage/runtime metrics), and chronological execution run history.

### `GET /api/v1/analytics/security/summary`, `/trends`, `/findings`

Supports `repositoryId?`, `from?`, `to?`, `interval?` (`day | week | month`), plus paginated/sorted finding queries (`severity`, `category`, `status`, `search`, `sortBy`, `sortOrder`, `page`, `limit`). Trends return only real timestamped buckets with zero synthetic interpolation.

### `GET /api/v1/analytics/code-reviews/summary` & `/trends`

Returns review sessions vs historical findings vs unique latest-review findings, refactoring recommendation complexity/risk counts, proposal-only patch validation counts, repository comparison, and timestamped activity trends.

---

## Technical Intelligence Reports (Authenticated, Owner-Scoped, Part 10)

### `POST /api/v1/reports/generate`

Generates and streams owner-scoped **PDF** (`pdfkit`, `application/pdf`) or formula-safe **CSV** (`text/csv; charset=utf-8`) reports directly without persisting report artifacts or exposing raw source code/secrets.

- Supported `reportType`: `COMBINED_INTELLIGENCE`, `REPOSITORY_HEALTH`, `SECURITY`, `AI_CODE_REVIEW`, `REFACTORING_RECOMMENDATIONS` (CSV only).
- **CSV Protections:** Neutralizes formula injection triggers (`=`, `+`, `-`, `@`, `\t`, `\r`), escapes RFC-4180 quotes/commas/newlines, scrubs secret patterns, caps rows at `500`, and sanitizes `Content-Disposition` filenames.

---

## GitHub Integration, Webhooks & Automated PR Review (Part 11)

> **Security & Automation Guarantees:** OAuth uses single-use DB-backed `state` + `S256` PKCE, and GitHub tokens are stored strictly with AES-256-GCM encryption (`GITHUB_TOKEN_ENCRYPTION_KEY`) and never exposed in API responses or logs. Webhooks verify `X-Hub-Signature-256` via timing-safe HMAC SHA-256 over raw HTTP bytes and track `X-GitHub-Delivery` idempotently. Automated PR reviews reuse the Part 9 review engine, map inline comments strictly onto valid right-side diff hunk lines, revalidate live PR `head.sha` before publishing, and never execute repo code or merge PRs.

### GitHub Account & Webhooks (`/api/v1/github`)

- `POST /api/v1/github/webhooks` — Signed GitHub webhook receiver (no user JWT required; strictly validates `X-Hub-Signature-256`, `X-GitHub-Event`, `X-GitHub-Delivery`). Handles `ping`, `pull_request`, `installation`, and `installation_repositories`.
- `GET /api/v1/github/overview` — Authenticated GitHub config readiness, active connected account metadata (no secrets), and installations.
- `POST /api/v1/github/oauth/start` & `POST /api/v1/github/oauth/callback` — PKCE + state-protected GitHub OAuth flow.
- `DELETE /api/v1/github/connection` — Disconnects GitHub account, wipes encrypted tokens, and disables repo automation.
- `GET /api/v1/github/accessible-repositories` — Lists paginated repositories from the user's installation or OAuth connection.

### Repository GitHub Links & PR Reviews (`/api/v1/repositories/:id/github`)

- `GET /api/v1/repositories/:id/github`, `POST .../connect`, `POST .../sync`, `PATCH .../automation`, `DELETE /` — Connect, synchronize metadata/branches, configure `autoReviewEnabled`/`dryRunOnly`/`autoPublishEnabled`/`reviewOnEvents`, or unlink.
- `GET /api/v1/repositories/:id/github/pull-requests` & `GET .../pull-requests/:prNumber` — List cached/live PRs and bounded changed files (`added`, `modified`, `removed`, `renamed`) with parsed diff hunk line numbers.
- `POST /api/v1/repositories/:id/github/pull-requests/:prNumber/analyze` — Queues a bounded BullMQ `github-pr-review` job (deduplicated per active `headSha`).
- `POST .../analyses/:analysisId/cancel` — Cancels an active queued/running PR analysis.
- `GET .../analyses/:analysisId/preview` — Generates dry-run publish preview after revalidating live PR `head.sha` and deduplicating existing PR comments.
- `POST .../analyses/:analysisId/publish` — Explicitly publishes validated summary + diff-mapped inline comments (`confirmPublish: true` required; returns `409 GITHUB_PR_STALE_HEAD` if commit moved).

---

## Error Envelope

Unmatched routes and server/validation errors return a consistent JSON structure:

```json
{
  "status": "error",
  "code": "ROUTE_NOT_FOUND",
  "message": "Route GET /api/v1/unknown was not found",
  "timestamp": "2026-12-12T09:30:00.000Z",
  "requestId": "uuid"
}
```
