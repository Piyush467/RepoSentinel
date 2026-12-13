# GitHub Integration & PR Automation Setup (Part 11)

This guide explains how to configure GitHub OAuth + PKCE, GitHub App installations, encrypted credential storage, HMAC SHA-256 webhooks, and safe Pull Request review publishing in RepoSentinel.

## 1. Security Model & Least-Privilege Permissions

RepoSentinel treats GitHub integration as a security-sensitive subsystem:

- **No plaintext tokens at rest:** Access and refresh tokens are encrypted with **AES-256-GCM** using a server-side 32-byte key (`GITHUB_TOKEN_ENCRYPTION_KEY`) and owner-bound AAD (`github-token:<userId>`). Encrypted columns never leave the backend API.
- **OAuth + PKCE + single-use state:** Initiating OAuth generates a cryptographic `state` (stored only as a SHA-256 hash) and PKCE `S256` `code_verifier` encrypted at rest with a 10-minute expiration, atomically consumed on callback.
- **Webhook HMAC SHA-256 verification:** Incoming webhooks on `POST /api/v1/github/webhooks` require exact `X-Hub-Signature-256` verification against the raw HTTP request bytes using `crypto.timingSafeEqual`, plus idempotent `X-GitHub-Delivery` tracking.
- **No code execution / no auto-merge:** Automated PR reviews reuse the Part 9 Code Review engine (`processCodeReviewJob` + `AiGenerationService` + Part 4 AST + Part 6 RAG) on bounded diff scopes. RepoSentinel never executes repository code, commits patches, or merges PRs.
- **Dry-run default & head SHA guard:** PR links default to `dryRunOnly: true` (`autoPublishEnabled: false`). Publishing validates that GitHub's live PR `head.sha` matches the analyzed commit and verifies every inline comment targets a valid right-side diff hunk line.

### Required GitHub App Permissions

| Permission        | Access       | Justification                                                                                   |
| :---------------- | :----------- | :---------------------------------------------------------------------------------------------- |
| **Contents**      | Read-only    | Read repository metadata, branch heads, and changed files at PR `head.sha`.                     |
| **Metadata**      | Read-only    | Mandatory baseline permission to list installation repositories.                                |
| **Pull requests** | Read & write | Read PR metadata/changed files and post explicitly authorized summary & inline review comments. |

### Subscribed Webhook Events

- `pull_request` (`opened`, `synchronize`, `reopened`, `ready_for_review`, `closed`)
- `installation` (`created`, `deleted`, `suspend`, `unsuspend`)
- `installation_repositories` (`added`, `removed`)

## 2. Generating Encryption Keys & Rotation

Generate a 32-byte hex key:

```bash
openssl rand -hex 32
```

Set in root `.env`:

```dotenv
GITHUB_TOKEN_KEY_VERSION=1
GITHUB_TOKEN_ENCRYPTION_KEY="your-64-hex-char-key"
GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS=""
```

### Rotating Keys Without Invalidating Existing Connections

1. Generate a new key with `openssl rand -hex 32`.
2. Move the old key to `GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS="v1:<old-hex-key>"`.
3. Increment `GITHUB_TOKEN_KEY_VERSION=2` and place the new key in `GITHUB_TOKEN_ENCRYPTION_KEY`.
4. Existing connections decrypt cleanly using their recorded `tokenKeyVersion` (`v1`), while new OAuth logins/refreshes encrypt with `v2`.

## 3. Configuring GitHub App & OAuth Locally

1. Create a GitHub App (Settings -> Developer settings -> GitHub Apps):
   - **Callback URL:** `http://localhost:3000/settings?github_callback=1`
   - **Request user authorization (OAuth) during installation:** Enabled (with PKCE supported)
   - **Webhook URL (for local testing use a tunnel like smee.io / cloudflared forwarding to Express):** `https://<your-tunnel>/api/v1/github/webhooks`
   - **Webhook Secret:** generate a random >= 32-character secret (`openssl rand -hex 32`).
   - Grant the least-privilege permissions and subscribe to the webhook events listed above.
2. Copy App ID, App Slug, Client ID, Client Secret, and generate a Private Key (`.pem`), formatting newlines as `\n` inside `GITHUB_APP_PRIVATE_KEY` in `.env`.
3. Configure `.env`:

```dotenv
GITHUB_CLIENT_ID=""
GITHUB_CLIENT_SECRET=""
GITHUB_OAUTH_REDIRECT_URI="http://localhost:3000/settings?github_callback=1"
GITHUB_APP_ID=""
GITHUB_APP_SLUG=""
GITHUB_APP_PRIVATE_KEY=""
GITHUB_WEBHOOK_SECRET=""
```

4. Visit **Settings** (`/settings`) in RepoSentinel to verify configuration badges (`CONFIGURED`, `HMAC READY`, `AES-256-GCM`) and authorize your GitHub account.

## 4. Automated PR Review Workflow

1. Open any RepoSentinel repository -> **Pull Requests** (`/repositories/[id]/pull-requests`).
2. Connect an accessible GitHub repository and synchronize metadata/branches.
3. Configure **PR Automation & Safety Policy**:
   - Enable webhook auto-analysis on selected PR events (`opened`, `synchronize`, `reopened`, `ready_for_review`).
   - Keep **Dry-run preview mode only** enabled to preview inline comments before manually publishing, or explicitly enable auto-publish when ready.
4. Worker deduplicates concurrent jobs for the same `(pullRequestId, headSha)` revision, bounds analyzed files (`GITHUB_PR_MAX_FILES=25`, `GITHUB_PR_MAX_PATCH_CHARS=12000`, worker concurrency `1`), excludes sensitive files (`.env`, keys, secrets), and rejects AI findings whose line spans do not overlap actual changed diff hunks.

## 5. Known Limitations

- Free/local runs without GitHub credentials display explicit setup status on `/settings` without fabricated data; webhook delivery testing locally requires forwarding traffic to `/api/v1/github/webhooks`.
- Repositories synced exclusively for metadata/PRs without completed full ingestion still inspect changed PR files cleanly, while deeper repository-wide AST/RAG cross-file enrichment improves once full ingestion + RAG indexing complete.
- Inline comments target right-side (`head`) diff hunk lines only; deleted-line-only hunks or findings outside PR hunks are preserved cleanly in `rejectedFindings` rather than forced onto invalid GitHub line numbers.
