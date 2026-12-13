# RepoSentinel End-to-End Demo & GitHub Verification Guide

This guide walks through a complete final-year project demonstration covering Parts 1–11 cleanly on a single Linux Mint / Ubuntu machine.

---

## 1. Pre-Demo Checklist

1. Ensure Docker services are running and healthy:
   ```bash
   pnpm docker:up
   pnpm docker:ps
   ```
2. Verify `.env` has `JWT_SECRET`, `GEMINI_API_KEY` (for live AI assistant/review), and `GITHUB_TOKEN_ENCRYPTION_KEY`.
3. Start the application (2 terminals cleanly when `START_EMBEDDED_WORKER=true`):
   - **Terminal 1:** `pnpm build:shared && pnpm dev:server` (waits for `http://localhost:4000`)
   - **Terminal 2:** `pnpm dev:client` (serves UI at `http://localhost:3000`)
4. Confirm health endpoints:
   - Open `http://localhost:4000/api/v1/health` -> PostgreSQL connected.
   - Sign in on `http://localhost:3000/login` -> check **Settings** (`/settings`) for AI provider readiness (`gemini-3.5-flash-lite`) and GitHub connection status.

---

## 2. Core End-to-End Platform Demo Flow (Parts 1–10)

1. **Repository Import & Ingestion (`/repositories`):**
   - Import a repository via public GitHub URL (e.g. `RepoSentinel` or a sample TypeScript/Python project) or upload a clean ZIP archive.
   - Show the 5-stage pipeline (`PENDING -> DOWNLOADING -> EXTRACTING -> INDEXING_FILES -> COMPLETED`) and discovered source files/language breakdown.
2. **AST Code Intelligence & Dependency Graph (`/repositories/[id]` -> Code Intelligence or `/code-intelligence`):**
   - Run **Code Intelligence** analysis.
   - Inspect parsed symbols (functions, classes, methods), internal/external module imports, unresolved imports, and any circular dependency SCC cycles in the interactive React Flow dependency graph.
3. **Security & Code Quality Scanning (`/security` or repository detail):**
   - Run **Security Scan** (Semgrep SAST rules, regex/entropy masked secret scanner, OSV.dev CVE checks, and AST cyclomatic/nesting/duplication quality metrics).
   - Highlight how secret findings display only `maskedEvidence` (never raw keys) and how triage status (`OPEN` -> `CONFIRMED` / `FIXED` / `IGNORED`) persists across re-scans.
4. **Local CPU RAG & Hybrid Search (`/ai-assistant` or repository detail):**
   - Trigger **Build RAG Index** (`Xenova/all-MiniLM-L6-v2` 384-d vectors in Qdrant, with `.env` & private key filtering).
   - Run a hybrid semantic + lexical query and inspect exact file paths, line ranges, and RRF scores.
5. **AI Repository Assistant (`/repositories/[id]/assistant`):**
   - Ask an architecture or authentication question (e.g., _"Explain the authentication flow and JWT verification"_). Show live LangGraph status, validated clickable citations, and ask an out-of-scope question (e.g., _"Where are Kubernetes Helm charts configured?"_) to demonstrate honest abstention.
6. **AI Code Review, Proposal Patches & Change Impact (`/repositories/[id]/code-review` & `/impact-analysis`):**
   - Run a scoped AI Code Review (`FILE` or `DIRECTORY`), inspect grounded findings, generate a **non-applying** proposed patch (`applied: false`, unified diff + Tree-sitter syntax verification), and open **Change Impact Analysis** to show direct/transitive dependents and deterministic risk score breakdown.
7. **Executive Dashboard, Analytics & Reports (`/dashboard`, `/repositories/[id]/analytics`, `/reports`):**
   - Show real aggregated KPIs, composite `0..100` repository health scores with domain breakdowns, security vs AI review separation, and download both a PDF Technical Intelligence Report and a formula-safe CSV export.

---

## 3. Manual Verification Procedure for Live GitHub PR Workflow (Part 11)

Because a live GitHub Pull Request must be opened on GitHub.com (never created automatically by automated tests), follow these steps when demonstrating Part 11 live:

1. **Verify GitHub OAuth & App Installation (`/settings`):**
   - Open `http://localhost:3000/settings`.
   - Confirm OAuth, GitHub App, Webhook HMAC, and AES-256-GCM badges show ready.
   - Confirm active connection (`@your-github-handle`) and detected GitHub App installation ID. If not yet connected, click **Connect GitHub Account** and authorize via GitHub OAuth + PKCE.
2. **Link & Sync Repository (`/repositories/[id]/pull-requests`):**
   - From the imported repository's detail page, click **Pull Requests**.
   - Select the repository from the **Accessible GitHub Repositories** dropdown (or enter Owner & Repo Name) and click **Connect GitHub Repository**.
   - Click **Sync Metadata** and verify branches and latest `head` commit SHA appear.
3. **Configure Automation Policy safely:**
   - Keep **Dry-run preview mode only (require explicit publish)** checked during demos so review comments are never posted unexpectedly.
   - Save the policy and confirm it persists on reload.
4. **Create a Safe Test Pull Request on GitHub:**
   - On GitHub (e.g., in a dedicated test branch such as `demo/pr-review-test`), add a small non-destructive code change with one intentional code-quality/security pattern (e.g., unsanitized string interpolation or missing error check) and open a Pull Request against `main`.
   - _(Optional webhook check)_ If forwarding webhooks via a tunnel (such as `smee.io` -> `http://localhost:4000/api/v1/github/webhooks`), inspect GitHub's App **Recent Deliveries** tab for HTTP `202` with `X-Hub-Signature-256` verification and check `github_webhook_deliveries` in PostgreSQL.
5. **List PRs, Trigger AI Analysis & Preview/Publish:**
   - In `/repositories/[id]/pull-requests`, verify the new test PR appears in the left PR list (`OPEN`).
   - Click **Changed Files** tab to confirm parsed diff patches and valid diff line numbers.
   - Click **Run AI PR Review** and wait for `COMPLETED` + `DRY_RUN_READY`.
   - Review mapped diff comments and note any `Unmapped Findings Guard` exclusions for off-diff lines.
   - Click **Refresh Live Preview** to verify live `head.sha` freshness check passes, check the confirmation checkbox, and (if desired for live demo) click **Publish Review to GitHub** to post the review + inline comments on GitHub.
   - **Re-test Stale Commit Guard (optional):** Push an empty commit to the PR branch on GitHub, click **Refresh Live Preview**, and confirm RepoSentinel blocks publishing with stale `head.sha` warning until re-analyzed.
