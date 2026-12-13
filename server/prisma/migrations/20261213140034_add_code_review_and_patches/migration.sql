-- CreateEnum
CREATE TYPE "CodeReviewScope" AS ENUM ('REPOSITORY', 'FILE', 'DIRECTORY', 'SYMBOL');

-- CreateEnum
CREATE TYPE "CodeReviewStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReviewFindingCategory" AS ENUM ('BUG', 'SECURITY', 'PERFORMANCE', 'ERROR_HANDLING', 'MAINTAINABILITY', 'DUPLICATION', 'ARCHITECTURE', 'TYPE_SAFETY');

-- CreateEnum
CREATE TYPE "ReviewFindingStatus" AS ENUM ('OPEN', 'ACCEPTED', 'DISMISSED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "RefactorComplexityRisk" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "PatchValidationStatus" AS ENUM ('VALID', 'SYNTAX_INVALID', 'STALE', 'REJECTED');

-- CreateTable
CREATE TABLE "code_reviews" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "bull_job_id" TEXT,
    "scope" "CodeReviewScope" NOT NULL,
    "target_file_id" TEXT,
    "target_path" TEXT,
    "target_symbol_id" TEXT,
    "target_symbol_name" TEXT,
    "status" "CodeReviewStatus" NOT NULL DEFAULT 'QUEUED',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "current_stage" TEXT,
    "summary" TEXT,
    "files_reviewed" INTEGER NOT NULL DEFAULT 0,
    "findings_count" INTEGER NOT NULL DEFAULT 0,
    "recommendations_count" INTEGER NOT NULL DEFAULT 0,
    "critical_count" INTEGER NOT NULL DEFAULT 0,
    "high_count" INTEGER NOT NULL DEFAULT 0,
    "medium_count" INTEGER NOT NULL DEFAULT 0,
    "low_count" INTEGER NOT NULL DEFAULT 0,
    "info_count" INTEGER NOT NULL DEFAULT 0,
    "category_counts" JSONB NOT NULL DEFAULT '{}',
    "provider" TEXT,
    "model" TEXT,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "total_tokens" INTEGER,
    "duration_ms" INTEGER,
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "code_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_findings" (
    "id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT,
    "symbol_id" TEXT,
    "category" "ReviewFindingCategory" NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "title" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "why_it_matters" TEXT NOT NULL,
    "recommended_fix" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "symbol_name" TEXT,
    "qualified_name" TEXT,
    "evidence_refs" JSONB NOT NULL DEFAULT '[]',
    "related_scan_finding_ids" JSONB NOT NULL DEFAULT '[]',
    "status" "ReviewFindingStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "review_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refactoring_recommendations" (
    "id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT,
    "symbol_id" TEXT,
    "title" TEXT NOT NULL,
    "problem_description" TEXT NOT NULL,
    "expected_benefit" TEXT NOT NULL,
    "proposed_solution" TEXT NOT NULL,
    "affected_files" JSONB NOT NULL DEFAULT '[]',
    "affected_symbols" JSONB NOT NULL DEFAULT '[]',
    "evidence_refs" JSONB NOT NULL DEFAULT '[]',
    "estimated_complexity" "RefactorComplexityRisk" NOT NULL,
    "risk_level" "RefactorComplexityRisk" NOT NULL,
    "relative_path" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refactoring_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposed_patches" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "review_id" TEXT NOT NULL,
    "finding_id" TEXT,
    "recommendation_id" TEXT,
    "file_id" TEXT,
    "relative_path" TEXT NOT NULL,
    "original_content_hash" TEXT NOT NULL,
    "original_snippet" TEXT NOT NULL,
    "proposed_replacement" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "unified_diff" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "validation_status" "PatchValidationStatus" NOT NULL,
    "validation_message" TEXT NOT NULL,
    "syntax_checked" BOOLEAN NOT NULL DEFAULT false,
    "syntax_valid" BOOLEAN,
    "applied" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposed_patches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "code_reviews_repository_id_owner_id_created_at_idx" ON "code_reviews"("repository_id", "owner_id", "created_at");

-- CreateIndex
CREATE INDEX "code_reviews_status_idx" ON "code_reviews"("status");

-- CreateIndex
CREATE INDEX "review_findings_review_id_idx" ON "review_findings"("review_id");

-- CreateIndex
CREATE INDEX "review_findings_repository_id_severity_idx" ON "review_findings"("repository_id", "severity");

-- CreateIndex
CREATE INDEX "review_findings_repository_id_category_idx" ON "review_findings"("repository_id", "category");

-- CreateIndex
CREATE INDEX "review_findings_repository_id_status_idx" ON "review_findings"("repository_id", "status");

-- CreateIndex
CREATE INDEX "refactoring_recommendations_review_id_idx" ON "refactoring_recommendations"("review_id");

-- CreateIndex
CREATE INDEX "refactoring_recommendations_repository_id_idx" ON "refactoring_recommendations"("repository_id");

-- CreateIndex
CREATE INDEX "proposed_patches_repository_id_created_at_idx" ON "proposed_patches"("repository_id", "created_at");

-- CreateIndex
CREATE INDEX "proposed_patches_review_id_idx" ON "proposed_patches"("review_id");

-- CreateIndex
CREATE INDEX "proposed_patches_finding_id_idx" ON "proposed_patches"("finding_id");

-- CreateIndex
CREATE INDEX "proposed_patches_recommendation_id_idx" ON "proposed_patches"("recommendation_id");

-- AddForeignKey
ALTER TABLE "code_reviews" ADD CONSTRAINT "code_reviews_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_reviews" ADD CONSTRAINT "code_reviews_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_findings" ADD CONSTRAINT "review_findings_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "code_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_findings" ADD CONSTRAINT "review_findings_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refactoring_recommendations" ADD CONSTRAINT "refactoring_recommendations_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "code_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refactoring_recommendations" ADD CONSTRAINT "refactoring_recommendations_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposed_patches" ADD CONSTRAINT "proposed_patches_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposed_patches" ADD CONSTRAINT "proposed_patches_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "code_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposed_patches" ADD CONSTRAINT "proposed_patches_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "review_findings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposed_patches" ADD CONSTRAINT "proposed_patches_recommendation_id_fkey" FOREIGN KEY ("recommendation_id") REFERENCES "refactoring_recommendations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
