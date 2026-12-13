# AI Provider Architecture & LLM Abstraction (Part 7)

## 1. Design Goals

RepoSentinel's Part 7 AI layer establishes a provider-independent LLM generation infrastructure under `server/src/services/ai/`:

- **Primary provider:** Google Gemini API via the official `@google/genai` SDK (`GoogleGenAI`).
- **Optional fallback provider:** Local Ollama HTTP API (`/api/chat`, `/api/tags`), disabled by default (`OLLAMA_ENABLED=false`) to respect CPU-only / 8 GB RAM hardware constraints.
- **Strict separation from embeddings:** Part 6's local `Xenova/all-MiniLM-L6-v2` (384-d) embeddings and Qdrant hybrid retrieval remain completely separate services in `server/src/services/rag/`.

## 2. Module Layout

```text
server/src/services/ai/
├── interfaces/
│   └── ai-provider.interface.ts    # AiProvider contract, request/response/telemetry types
├── providers/
│   ├── gemini.provider.ts          # Official @google/genai SDK integration
│   └── ollama.provider.ts          # Optional local Ollama REST integration (no auto-pull)
├── factory/
│   └── provider-factory.ts         # Resolves primary/fallback chain from env config
├── services/
│   └── ai-generation.service.ts    # Bounded retry, fallback orchestration, telemetry, health
├── utils/
│   ├── ai-error.ts                 # Normalized AiProviderError + secret-scrubbing classifiers
│   ├── retry.ts                    # Request validation, AbortSignal timeout, jittered backoff
│   ├── structured-output.ts        # Zod -> JSON Schema conversion & strict output validation
│   └── token-usage.ts              # Provider token metadata normalization (null if absent)
└── index.ts
```

Every provider implements the shared `AiProvider` interface:

- `generate(request)` -> `AiGenerationResponse`
- `generateStructured(request)` -> `AiStructuredGenerationResponse<T>`
- `healthCheck()` -> `AiProviderHealthStatus`

## 3. Provider Selection, Retries & Fallback Rules

`AiGenerationService` orchestrates execution as follows:

1. **Upfront Request Validation:** Validates prompt/messages, `temperature` (`0..2`), `maxTokens` (`> 0`), and `timeoutMs` (`>= 100`). Invalid requests throw `INVALID_REQUEST` immediately with `retryable: false` and `fallbackEligible: false`.
2. **Primary Execution with Bounded Retries:** Attempts `AI_PRIMARY_PROVIDER` (default `gemini`) using exponential backoff with jitter (`AI_MAX_RETRIES`, `AI_RETRY_BASE_DELAY_MS`) only for retryable transient errors (`RATE_LIMITED`, `TIMEOUT`, `UNAVAILABLE`, `PROVIDER_ERROR`).
3. **Strict Non-Fallback Conditions:** Authentication failures (`AUTH_ERROR`), invalid requests (`INVALID_REQUEST`), malformed model outputs (`MALFORMED_OUTPUT`), and unsupported operations (`UNSUPPORTED`) never trigger retries or fallback.
4. **Eligible Fallback to Ollama:** If `AI_FALLBACK_ENABLED=true`, `AI_FALLBACK_PROVIDER` differs from primary, and the fallback provider is both enabled and configured, eligible primary failures (`RATE_LIMITED`, `QUOTA_EXHAUSTED`, `TIMEOUT`, `UNAVAILABLE`, `MODEL_MISSING`, or unconfigured primary) fall back once to Ollama.
5. **Normalized Errors & Secret Protection:** `sanitizeSensitiveErrorText` scrubs API keys (`AIza...`, `AQ....`), `Bearer` tokens, `x-goog-api-key` headers, and query `?key=` values from errors. Telemetry logs record `provider`, `model`, `durationMs`, `attempts`, `fallbackUsed`, `tokenUsage`, and `requestId`, never raw prompts, generated text, or credentials.

## 4. Structured Output & Token Usage Guarantees

- Zod schemas are converted to JSON Schema via `z.toJSONSchema` (stripping `$schema` for provider compatibility) and passed to Gemini (`responseMimeType: "application/json"`, `responseJsonSchema`) and Ollama (`format`, defaulting `temperature: 0` when unspecified).
- Responses are parsed as JSON and validated via `schema.safeParse`; malformed JSON or schema mismatches raise `MALFORMED_OUTPUT` without fabricating partial fields.
- Token counts (`inputTokens`, `outputTokens`, `totalTokens`, optional `cachedTokens` / `reasoningTokens`) are mapped strictly from provider response metadata and remain `null` when omitted.

## 5. Free-Tier & Hardware Limitations

- **Gemini API Free Tier:** Subject to per-project RPM, TPM, and RPD caps and model lifecycle changes (for example, `gemini-3.5-flash-lite` is the recommended fast baseline; legacy `gemini-2.5-flash` may return `404 NOT_FOUND` for newer API projects). Data on the free tier may be subject to Google AI Studio's free-tier terms.
- **Ollama on 8 GB RAM / CPU-only:** Ollama models are never pulled automatically. Running local 7B models on 8 GB RAM alongside Docker services and Node workers can compete for memory; keep `OLLAMA_ENABLED=false` unless an Ollama server and model are intentionally running.

---

## 6. Agentic RAG Workflow & Security Model (Part 8)

RepoSentinel Part 8 layers a LangGraph.js (`@langchain/langgraph` `StateGraph` + `Annotation.Root`) repository assistant workflow (`server/src/services/assistant/`) on top of Part 6 hybrid RAG and Part 7 `AiGenerationService`:

- **Framework Choice:** `@langchain/langgraph` (`1.8.0`) verified compatible with Node `22.21.1`, TypeScript `5.8.3` (`NodeNext`), and Zod `4.6.7`.
- **Bounded State Graph:**
  1. `classifyQuestion` -> categorizes into `GENERAL_REPOSITORY`, `FILE_EXPLANATION`, `FUNCTION_EXPLANATION`, `SYMBOL_LOOKUP`, `DEPENDENCY_ANALYSIS`, `AUTHENTICATION_FLOW`, `SECURITY_ANALYSIS`, `CODE_FLOW`, `ARCHITECTURE`, `COMPARISON`, or `UNKNOWN`, while extracting file paths, symbols, and non-stopword keywords.
  2. `planRetrieval` -> builds bounded search queries, AST symbol targets, and dependency/security flags.
  3. `retrieveEvidence` -> runs Part 6 `searchRepositoryHybrid` (MiniLM + Qdrant + PostgreSQL lexical), targeted AST `CodeSymbol` / `RepositoryFile` verified disk reads, `CodeDependency` multi-file expansion, and masked `ScanFinding` lookups, assigning sequential `E1..En` IDs.
  4. `evaluateEvidence` -> deterministically checks eligible files, requested file paths/symbols, keyword grounding (preventing low-cosine semantic hits on out-of-scope topics from passing), and multi-file coverage. Insufficient evidence loops through `rewriteQuery -> retrieveEvidence` up to `ASSISTANT_MAX_RETRIEVAL_ATTEMPTS` (default `2`) and abstains cleanly if unresolved.
  5. `buildContext` -> escapes XML-like boundary tags inside untrusted repo snippets, scrubs secrets, enforces `ASSISTANT_MAX_CONTEXT_CHARS` (`14000`), and bounds history to `ASSISTANT_MAX_HISTORY_TURNS` (`6`).
  6. `generateAnswer` -> calls `AiGenerationService.generateStructured()` (Gemini primary, Ollama optional fallback) requiring `evidenceId` citations (`[E1]`, `[E2]`, ...).
  7. `validateCitations` -> verifies every claimed `[E#]` and `path:line` against retrieved `evidenceMap`, allowing at most 1 bounded repair pass (`generateAnswer`) before stripping invalid citations or abstaining in `finalizeResponse`.
- **Prompt-Injection Defense:** Retrieved code, comments, and docs are placed inside escaped `<repository_evidence>` tags and explicitly marked as untrusted data; repository contents cannot alter system prompts, user permissions, repository scoping, or trigger shell/network execution.

---

## 7. AI Code Review & Proposal-Only Patches (Part 9)

Part 9 (`server/src/services/code-review/`) consumes Part 7 `AiGenerationService.generateStructured()` inside bounded worker batches (`CODE_REVIEW_QUEUE_NAME`, concurrency `1`) and an on-demand patch proposal generator:

- **Evidence Grounding:** `processCodeReviewJob` pairs AST symbols, dependency edges, quality metrics, and masked `ScanFinding` context with secret-scrubbed `<file_content>` slices (`escapeReviewTags`), dropping any finding/recommendation whose file path, line span, or excerpt cannot be verified on disk.
- **Safe Patch Guardrails:** `generateSafeProposedPatch` and `validateProposedPatchSafely` forbid sensitive targets (`.env`, keys), enforce path containment and size bounds (`12,000` chars / `300` lines), compute unified diffs without altering disk files, check syntax via in-memory `web-tree-sitter` WASM (`SYNTAX_INVALID` vs `VALID`), and auto-transition to `STALE` if `originalContentHash` diverges on disk.
