-- CreateEnum
CREATE TYPE "ChunkType" AS ENUM ('FUNCTION', 'METHOD', 'CLASS', 'INTERFACE', 'TYPE_ALIAS', 'ENUM', 'MODULE_DECLARATION', 'FILE_SECTION');

-- CreateEnum
CREATE TYPE "ChunkIndexStatus" AS ENUM ('PENDING', 'INDEXED', 'FAILED');

-- CreateEnum
CREATE TYPE "IndexingRunStatus" AS ENUM ('PENDING', 'CHUNKING', 'EMBEDDING', 'UPSERTING_VECTORS', 'CLEANING_STALE', 'COMPLETED', 'PARTIAL', 'FAILED');

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "rag_index_status" "IndexingRunStatus";

-- CreateTable
CREATE TABLE "code_chunks" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "symbol_id" TEXT,
    "qdrant_point_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "symbol_name" TEXT,
    "qualified_name" TEXT,
    "symbol_kind" "SymbolKind",
    "parent_symbol_name" TEXT,
    "exported" BOOLEAN NOT NULL DEFAULT false,
    "chunk_type" "ChunkType" NOT NULL,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "content_hash" TEXT NOT NULL,
    "token_estimate" INTEGER NOT NULL DEFAULT 0,
    "indexing_status" "ChunkIndexStatus" NOT NULL DEFAULT 'PENDING',
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "code_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "embedding_indexes" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model_name" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "collection_name" TEXT NOT NULL,
    "status" "IndexingRunStatus" NOT NULL DEFAULT 'PENDING',
    "indexed_chunk_count" INTEGER NOT NULL DEFAULT 0,
    "failed_chunk_count" INTEGER NOT NULL DEFAULT 0,
    "last_indexed_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "embedding_indexes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "indexing_runs" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "bull_job_id" TEXT,
    "status" "IndexingRunStatus" NOT NULL DEFAULT 'PENDING',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "current_stage" TEXT,
    "total_files" INTEGER NOT NULL DEFAULT 0,
    "processed_files" INTEGER NOT NULL DEFAULT 0,
    "total_chunks" INTEGER NOT NULL DEFAULT 0,
    "embedded_chunks" INTEGER NOT NULL DEFAULT 0,
    "skipped_unchanged_chunks" INTEGER NOT NULL DEFAULT 0,
    "removed_stale_chunks" INTEGER NOT NULL DEFAULT 0,
    "failed_chunks" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER,
    "error_message" TEXT,
    "error_details" JSONB,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "indexing_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_idx" ON "code_chunks"("repository_id");

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_file_id_idx" ON "code_chunks"("repository_id", "file_id");

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_content_hash_idx" ON "code_chunks"("repository_id", "content_hash");

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_relative_path_idx" ON "code_chunks"("repository_id", "relative_path");

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_symbol_name_idx" ON "code_chunks"("repository_id", "symbol_name");

-- CreateIndex
CREATE INDEX "code_chunks_repository_id_indexing_status_idx" ON "code_chunks"("repository_id", "indexing_status");

-- CreateIndex
CREATE UNIQUE INDEX "code_chunks_repository_id_qdrant_point_id_key" ON "code_chunks"("repository_id", "qdrant_point_id");

-- CreateIndex
CREATE UNIQUE INDEX "embedding_indexes_repository_id_key" ON "embedding_indexes"("repository_id");

-- CreateIndex
CREATE INDEX "embedding_indexes_status_idx" ON "embedding_indexes"("status");

-- CreateIndex
CREATE INDEX "indexing_runs_repository_id_created_at_idx" ON "indexing_runs"("repository_id", "created_at");

-- CreateIndex
CREATE INDEX "indexing_runs_status_idx" ON "indexing_runs"("status");

-- AddForeignKey
ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "repository_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_symbol_id_fkey" FOREIGN KEY ("symbol_id") REFERENCES "code_symbols"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "embedding_indexes" ADD CONSTRAINT "embedding_indexes_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "indexing_runs" ADD CONSTRAINT "indexing_runs_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
