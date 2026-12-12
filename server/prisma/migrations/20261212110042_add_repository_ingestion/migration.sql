-- CreateEnum
CREATE TYPE "RepositorySourceType" AS ENUM ('ZIP', 'GITHUB');

-- CreateEnum
CREATE TYPE "IngestionStatus" AS ENUM ('PENDING', 'DOWNLOADING', 'EXTRACTING', 'INDEXING_FILES', 'COMPLETED', 'FAILED');

-- DropIndex
DROP INDEX "repositories_full_name_key";

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "commit_sha" TEXT,
ADD COLUMN     "directory_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "eligible_files" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "error_message" TEXT,
ADD COLUMN     "github_owner" TEXT,
ADD COLUMN     "github_repo" TEXT,
ADD COLUMN     "github_url" TEXT,
ADD COLUMN     "ingestion_completed_at" TIMESTAMP(3),
ADD COLUMN     "ingestion_started_at" TIMESTAMP(3),
ADD COLUMN     "language_stats" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "repository_size_bytes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "source_type" "RepositorySourceType" NOT NULL DEFAULT 'GITHUB',
ADD COLUMN     "status" "IngestionStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "storage_path" TEXT,
ADD COLUMN     "total_files" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "total_source_size_bytes" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "remote_url" DROP NOT NULL;

-- CreateTable
CREATE TABLE "repository_files" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "extension" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256_hash" TEXT NOT NULL,
    "line_count" INTEGER,
    "is_generated" BOOLEAN NOT NULL DEFAULT false,
    "is_analyzable" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repository_ingestion_jobs" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "bull_job_id" TEXT,
    "source_type" "RepositorySourceType" NOT NULL,
    "status" "IngestionStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "metadata" JSONB,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_ingestion_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "repository_files_repository_id_idx" ON "repository_files"("repository_id");

-- CreateIndex
CREATE INDEX "repository_files_repository_id_language_idx" ON "repository_files"("repository_id", "language");

-- CreateIndex
CREATE INDEX "repository_files_repository_id_is_analyzable_idx" ON "repository_files"("repository_id", "is_analyzable");

-- CreateIndex
CREATE UNIQUE INDEX "repository_files_repository_id_relative_path_key" ON "repository_files"("repository_id", "relative_path");

-- CreateIndex
CREATE INDEX "repository_ingestion_jobs_repository_id_idx" ON "repository_ingestion_jobs"("repository_id");

-- CreateIndex
CREATE INDEX "repository_ingestion_jobs_status_idx" ON "repository_ingestion_jobs"("status");

-- CreateIndex
CREATE INDEX "repositories_owner_id_created_at_idx" ON "repositories"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "repositories_owner_id_github_owner_github_repo_default_bran_idx" ON "repositories"("owner_id", "github_owner", "github_repo", "default_branch");

-- CreateIndex
CREATE INDEX "repositories_status_idx" ON "repositories"("status");

-- AddForeignKey
ALTER TABLE "repository_files" ADD CONSTRAINT "repository_files_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repository_ingestion_jobs" ADD CONSTRAINT "repository_ingestion_jobs_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
