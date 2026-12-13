-- CreateEnum
CREATE TYPE "GitHubConnectionType" AS ENUM ('OAUTH', 'GITHUB_APP_INSTALLATION');

-- CreateEnum
CREATE TYPE "GitHubConnectionStatus" AS ENUM ('ACTIVE', 'DISCONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "GitHubPrState" AS ENUM ('OPEN', 'CLOSED', 'MERGED');

-- CreateEnum
CREATE TYPE "GitHubPrFileStatus" AS ENUM ('ADDED', 'MODIFIED', 'REMOVED', 'RENAMED', 'COPIED', 'CHANGED');

-- CreateEnum
CREATE TYPE "GitHubPrAnalysisStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "GitHubWebhookDeliveryStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- CreateEnum
CREATE TYPE "GitHubPrPublishStatus" AS ENUM ('NOT_PUBLISHED', 'DRY_RUN_READY', 'PUBLISHED', 'FAILED');

-- CreateTable
CREATE TABLE "github_connections" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "connection_type" "GitHubConnectionType" NOT NULL DEFAULT 'OAUTH',
    "status" "GitHubConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "github_user_id" TEXT NOT NULL,
    "github_login" TEXT NOT NULL,
    "github_name" TEXT,
    "github_avatar_url" TEXT,
    "scopes" JSONB NOT NULL DEFAULT '[]',
    "access_token_ciphertext" TEXT,
    "access_token_iv" TEXT,
    "access_token_auth_tag" TEXT,
    "refresh_token_ciphertext" TEXT,
    "refresh_token_iv" TEXT,
    "refresh_token_auth_tag" TEXT,
    "token_key_version" INTEGER NOT NULL DEFAULT 1,
    "token_expires_at" TIMESTAMP(3),
    "refresh_token_expires_at" TIMESTAMP(3),
    "last_validated_at" TIMESTAMP(3),
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_oauth_states" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "state_hash" TEXT NOT NULL,
    "code_verifier_ciphertext" TEXT NOT NULL,
    "code_verifier_iv" TEXT NOT NULL,
    "code_verifier_auth_tag" TEXT NOT NULL,
    "token_key_version" INTEGER NOT NULL DEFAULT 1,
    "redirect_path" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "github_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_installations" (
    "id" TEXT NOT NULL,
    "connection_id" TEXT,
    "user_id" TEXT,
    "installation_id" INTEGER NOT NULL,
    "account_id" TEXT NOT NULL,
    "account_login" TEXT NOT NULL,
    "account_type" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "repository_selection" TEXT NOT NULL,
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "events" JSONB NOT NULL DEFAULT '[]',
    "suspended_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_repo_links" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "connection_id" TEXT,
    "installation_id" TEXT,
    "github_repo_id" TEXT NOT NULL,
    "github_owner" TEXT NOT NULL,
    "github_repo" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "html_url" TEXT NOT NULL,
    "default_branch" TEXT NOT NULL,
    "is_private" BOOLEAN NOT NULL DEFAULT false,
    "branches" JSONB NOT NULL DEFAULT '[]',
    "last_synced_at" TIMESTAMP(3),
    "last_synced_commit_sha" TEXT,
    "sync_status" TEXT NOT NULL DEFAULT 'CONNECTED',
    "sync_error" TEXT,
    "auto_review_enabled" BOOLEAN NOT NULL DEFAULT false,
    "auto_publish_enabled" BOOLEAN NOT NULL DEFAULT false,
    "dry_run_only" BOOLEAN NOT NULL DEFAULT true,
    "review_on_events" JSONB NOT NULL DEFAULT '["opened","synchronize","reopened"]',
    "max_files_per_pr" INTEGER NOT NULL DEFAULT 25,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_repo_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_webhook_deliveries" (
    "id" TEXT NOT NULL,
    "delivery_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "action" TEXT,
    "installation_id" INTEGER,
    "repository_full_name" TEXT,
    "signature_valid" BOOLEAN NOT NULL DEFAULT false,
    "status" "GitHubWebhookDeliveryStatus" NOT NULL DEFAULT 'RECEIVED',
    "payload_summary" JSONB NOT NULL DEFAULT '{}',
    "error_message" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "github_webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_pull_requests" (
    "id" TEXT NOT NULL,
    "repo_link_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "pr_number" INTEGER NOT NULL,
    "github_pr_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "state" "GitHubPrState" NOT NULL DEFAULT 'OPEN',
    "is_draft" BOOLEAN NOT NULL DEFAULT false,
    "author_login" TEXT NOT NULL,
    "base_branch" TEXT NOT NULL,
    "base_sha" TEXT NOT NULL,
    "head_branch" TEXT NOT NULL,
    "head_sha" TEXT NOT NULL,
    "html_url" TEXT NOT NULL,
    "changed_files_count" INTEGER NOT NULL DEFAULT 0,
    "additions" INTEGER NOT NULL DEFAULT 0,
    "deletions" INTEGER NOT NULL DEFAULT 0,
    "last_fetched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_pull_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_pull_request_files" (
    "id" TEXT NOT NULL,
    "pull_request_id" TEXT NOT NULL,
    "head_sha" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "previous_filename" TEXT,
    "status" "GitHubPrFileStatus" NOT NULL,
    "additions" INTEGER NOT NULL DEFAULT 0,
    "deletions" INTEGER NOT NULL DEFAULT 0,
    "changes" INTEGER NOT NULL DEFAULT 0,
    "patch_truncated" BOOLEAN NOT NULL DEFAULT false,
    "patch_text" TEXT,
    "valid_right_lines" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "github_pull_request_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_pr_analyses" (
    "id" TEXT NOT NULL,
    "repo_link_id" TEXT NOT NULL,
    "pull_request_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "code_review_id" TEXT,
    "head_sha" TEXT NOT NULL,
    "active_revision_key" TEXT,
    "trigger_source" TEXT NOT NULL DEFAULT 'MANUAL',
    "webhook_delivery_id" TEXT,
    "status" "GitHubPrAnalysisStatus" NOT NULL DEFAULT 'QUEUED',
    "publish_status" "GitHubPrPublishStatus" NOT NULL DEFAULT 'NOT_PUBLISHED',
    "bull_job_id" TEXT,
    "total_changed_files" INTEGER NOT NULL DEFAULT 0,
    "analyzed_files_count" INTEGER NOT NULL DEFAULT 0,
    "mapped_findings_count" INTEGER NOT NULL DEFAULT 0,
    "rejected_findings_count" INTEGER NOT NULL DEFAULT 0,
    "summary_markdown" TEXT,
    "mapped_comments" JSONB NOT NULL DEFAULT '[]',
    "rejected_findings" JSONB NOT NULL DEFAULT '[]',
    "publish_preview" JSONB,
    "published_review_id" TEXT,
    "published_head_sha" TEXT,
    "published_at" TIMESTAMP(3),
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "github_pr_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "github_connections_user_id_status_idx" ON "github_connections"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "github_connections_user_id_github_user_id_key" ON "github_connections"("user_id", "github_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "github_oauth_states_state_hash_key" ON "github_oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "github_oauth_states_user_id_created_at_idx" ON "github_oauth_states"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "github_oauth_states_expires_at_idx" ON "github_oauth_states"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "github_installations_installation_id_key" ON "github_installations"("installation_id");

-- CreateIndex
CREATE INDEX "github_installations_user_id_idx" ON "github_installations"("user_id");

-- CreateIndex
CREATE INDEX "github_installations_account_login_idx" ON "github_installations"("account_login");

-- CreateIndex
CREATE UNIQUE INDEX "github_repo_links_repository_id_key" ON "github_repo_links"("repository_id");

-- CreateIndex
CREATE INDEX "github_repo_links_owner_id_idx" ON "github_repo_links"("owner_id");

-- CreateIndex
CREATE INDEX "github_repo_links_github_owner_github_repo_idx" ON "github_repo_links"("github_owner", "github_repo");

-- CreateIndex
CREATE INDEX "github_repo_links_installation_id_idx" ON "github_repo_links"("installation_id");

-- CreateIndex
CREATE UNIQUE INDEX "github_webhook_deliveries_delivery_id_key" ON "github_webhook_deliveries"("delivery_id");

-- CreateIndex
CREATE INDEX "github_webhook_deliveries_event_created_at_idx" ON "github_webhook_deliveries"("event", "created_at");

-- CreateIndex
CREATE INDEX "github_webhook_deliveries_installation_id_idx" ON "github_webhook_deliveries"("installation_id");

-- CreateIndex
CREATE INDEX "github_pull_requests_repository_id_state_idx" ON "github_pull_requests"("repository_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "github_pull_requests_repo_link_id_pr_number_key" ON "github_pull_requests"("repo_link_id", "pr_number");

-- CreateIndex
CREATE INDEX "github_pull_request_files_pull_request_id_head_sha_idx" ON "github_pull_request_files"("pull_request_id", "head_sha");

-- CreateIndex
CREATE UNIQUE INDEX "github_pull_request_files_pull_request_id_head_sha_filename_key" ON "github_pull_request_files"("pull_request_id", "head_sha", "filename");

-- CreateIndex
CREATE UNIQUE INDEX "github_pr_analyses_active_revision_key_key" ON "github_pr_analyses"("active_revision_key");

-- CreateIndex
CREATE INDEX "github_pr_analyses_repository_id_created_at_idx" ON "github_pr_analyses"("repository_id", "created_at");

-- CreateIndex
CREATE INDEX "github_pr_analyses_pull_request_id_head_sha_idx" ON "github_pr_analyses"("pull_request_id", "head_sha");

-- CreateIndex
CREATE INDEX "github_pr_analyses_owner_id_created_at_idx" ON "github_pr_analyses"("owner_id", "created_at");

-- AddForeignKey
ALTER TABLE "github_connections" ADD CONSTRAINT "github_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_oauth_states" ADD CONSTRAINT "github_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_installations" ADD CONSTRAINT "github_installations_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "github_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_installations" ADD CONSTRAINT "github_installations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_repo_links" ADD CONSTRAINT "github_repo_links_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_repo_links" ADD CONSTRAINT "github_repo_links_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_repo_links" ADD CONSTRAINT "github_repo_links_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "github_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_repo_links" ADD CONSTRAINT "github_repo_links_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "github_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pull_requests" ADD CONSTRAINT "github_pull_requests_repo_link_id_fkey" FOREIGN KEY ("repo_link_id") REFERENCES "github_repo_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pull_requests" ADD CONSTRAINT "github_pull_requests_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pull_request_files" ADD CONSTRAINT "github_pull_request_files_pull_request_id_fkey" FOREIGN KEY ("pull_request_id") REFERENCES "github_pull_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pr_analyses" ADD CONSTRAINT "github_pr_analyses_repo_link_id_fkey" FOREIGN KEY ("repo_link_id") REFERENCES "github_repo_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pr_analyses" ADD CONSTRAINT "github_pr_analyses_pull_request_id_fkey" FOREIGN KEY ("pull_request_id") REFERENCES "github_pull_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pr_analyses" ADD CONSTRAINT "github_pr_analyses_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pr_analyses" ADD CONSTRAINT "github_pr_analyses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_pr_analyses" ADD CONSTRAINT "github_pr_analyses_code_review_id_fkey" FOREIGN KEY ("code_review_id") REFERENCES "code_reviews"("id") ON DELETE SET NULL ON UPDATE CASCADE;
