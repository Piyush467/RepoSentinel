-- CreateEnum
CREATE TYPE "CodeIntelligenceStatus" AS ENUM ('PENDING', 'DISCOVERING_FILES', 'PARSING', 'RESOLVING_DEPENDENCIES', 'BUILDING_GRAPH', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "SymbolKind" AS ENUM ('FUNCTION', 'ARROW_FUNCTION', 'CLASS', 'METHOD', 'CONSTRUCTOR', 'INTERFACE', 'TYPE_ALIAS', 'ENUM', 'VARIABLE', 'EXPORT', 'IMPORT');

-- CreateEnum
CREATE TYPE "DependencyResolutionStatus" AS ENUM ('INTERNAL_RESOLVED', 'EXTERNAL_PACKAGE', 'UNRESOLVED', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "DependencyType" AS ENUM ('STATIC_IMPORT', 'DYNAMIC_IMPORT', 'RE_EXPORT', 'PYTHON_IMPORT', 'PYTHON_FROM_IMPORT');

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "code_intelligence_status" "CodeIntelligenceStatus";

-- CreateTable
CREATE TABLE "code_intelligence_runs" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "bull_job_id" TEXT,
    "status" "CodeIntelligenceStatus" NOT NULL DEFAULT 'PENDING',
    "parser_version" TEXT NOT NULL DEFAULT 'web-tree-sitter-0.24',
    "files_scanned" INTEGER NOT NULL DEFAULT 0,
    "files_parsed" INTEGER NOT NULL DEFAULT 0,
    "files_skipped" INTEGER NOT NULL DEFAULT 0,
    "parse_error_count" INTEGER NOT NULL DEFAULT 0,
    "symbol_count" INTEGER NOT NULL DEFAULT 0,
    "dependency_count" INTEGER NOT NULL DEFAULT 0,
    "internal_dependency_count" INTEGER NOT NULL DEFAULT 0,
    "external_dependency_count" INTEGER NOT NULL DEFAULT 0,
    "unresolved_dependency_count" INTEGER NOT NULL DEFAULT 0,
    "cycle_count" INTEGER NOT NULL DEFAULT 0,
    "cycles" JSONB NOT NULL DEFAULT '[]',
    "error_message" TEXT,
    "error_details" JSONB,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "code_intelligence_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_symbols" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "SymbolKind" NOT NULL,
    "language" TEXT NOT NULL,
    "qualified_name" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "start_column" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "end_column" INTEGER NOT NULL,
    "parent_symbol_id" TEXT,
    "parent_symbol_name" TEXT,
    "exported" BOOLEAN NOT NULL DEFAULT false,
    "is_default_export" BOOLEAN NOT NULL DEFAULT false,
    "signature" TEXT,
    "identity_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "code_symbols_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_dependencies" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "source_file_id" TEXT NOT NULL,
    "target_file_id" TEXT,
    "source_path" TEXT NOT NULL,
    "target_path" TEXT,
    "raw_specifier" TEXT NOT NULL,
    "imported_names" JSONB NOT NULL DEFAULT '[]',
    "dependency_type" "DependencyType" NOT NULL,
    "resolution_status" "DependencyResolutionStatus" NOT NULL,
    "start_line" INTEGER NOT NULL,
    "start_column" INTEGER NOT NULL,
    "identity_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "code_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "code_intelligence_runs_repository_id_created_at_idx" ON "code_intelligence_runs"("repository_id", "created_at");

-- CreateIndex
CREATE INDEX "code_intelligence_runs_status_idx" ON "code_intelligence_runs"("status");

-- CreateIndex
CREATE INDEX "code_symbols_repository_id_idx" ON "code_symbols"("repository_id");

-- CreateIndex
CREATE INDEX "code_symbols_repository_id_language_idx" ON "code_symbols"("repository_id", "language");

-- CreateIndex
CREATE INDEX "code_symbols_repository_id_kind_idx" ON "code_symbols"("repository_id", "kind");

-- CreateIndex
CREATE INDEX "code_symbols_repository_id_exported_idx" ON "code_symbols"("repository_id", "exported");

-- CreateIndex
CREATE INDEX "code_symbols_repository_id_name_idx" ON "code_symbols"("repository_id", "name");

-- CreateIndex
CREATE INDEX "code_symbols_file_id_idx" ON "code_symbols"("file_id");

-- CreateIndex
CREATE UNIQUE INDEX "code_symbols_repository_id_identity_hash_key" ON "code_symbols"("repository_id", "identity_hash");

-- CreateIndex
CREATE INDEX "code_dependencies_repository_id_idx" ON "code_dependencies"("repository_id");

-- CreateIndex
CREATE INDEX "code_dependencies_repository_id_resolution_status_idx" ON "code_dependencies"("repository_id", "resolution_status");

-- CreateIndex
CREATE INDEX "code_dependencies_source_file_id_idx" ON "code_dependencies"("source_file_id");

-- CreateIndex
CREATE INDEX "code_dependencies_target_file_id_idx" ON "code_dependencies"("target_file_id");

-- CreateIndex
CREATE UNIQUE INDEX "code_dependencies_repository_id_identity_hash_key" ON "code_dependencies"("repository_id", "identity_hash");

-- AddForeignKey
ALTER TABLE "code_intelligence_runs" ADD CONSTRAINT "code_intelligence_runs_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_symbols" ADD CONSTRAINT "code_symbols_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_symbols" ADD CONSTRAINT "code_symbols_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "repository_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_dependencies" ADD CONSTRAINT "code_dependencies_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_dependencies" ADD CONSTRAINT "code_dependencies_source_file_id_fkey" FOREIGN KEY ("source_file_id") REFERENCES "repository_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_dependencies" ADD CONSTRAINT "code_dependencies_target_file_id_fkey" FOREIGN KEY ("target_file_id") REFERENCES "repository_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
