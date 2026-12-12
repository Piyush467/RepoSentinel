-- CreateEnum
CREATE TYPE "SecurityScanStatus" AS ENUM ('PENDING', 'RUNNING_SEMGREP', 'SCANNING_SECRETS', 'SCANNING_DEPENDENCIES', 'COMPUTING_QUALITY', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "ScannerStageStatus" AS ENUM ('PENDING', 'COMPLETED', 'SKIPPED_UNAVAILABLE', 'FAILED');

-- CreateEnum
CREATE TYPE "FindingCategory" AS ENUM ('SECURITY', 'SECRET', 'DEPENDENCY_VULNERABILITY', 'CODE_QUALITY');

-- CreateEnum
CREATE TYPE "FindingSeverity" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO');

-- CreateEnum
CREATE TYPE "FindingConfidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "FindingStatus" AS ENUM ('OPEN', 'CONFIRMED', 'FIXED', 'IGNORED');

-- CreateEnum
CREATE TYPE "FindingTool" AS ENUM ('SEMGREP', 'SECRET_SCANNER', 'OSV', 'CODE_QUALITY');

-- AlterTable
ALTER TABLE "repositories" ADD COLUMN     "security_scan_status" "SecurityScanStatus";

-- CreateTable
CREATE TABLE "repository_scans" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "bull_job_id" TEXT,
    "status" "SecurityScanStatus" NOT NULL DEFAULT 'PENDING',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "current_stage" TEXT,
    "semgrep_status" "ScannerStageStatus" NOT NULL DEFAULT 'PENDING',
    "secrets_status" "ScannerStageStatus" NOT NULL DEFAULT 'PENDING',
    "osv_status" "ScannerStageStatus" NOT NULL DEFAULT 'PENDING',
    "quality_status" "ScannerStageStatus" NOT NULL DEFAULT 'PENDING',
    "scanner_errors" JSONB NOT NULL DEFAULT '{}',
    "total_findings" INTEGER NOT NULL DEFAULT 0,
    "critical_count" INTEGER NOT NULL DEFAULT 0,
    "high_count" INTEGER NOT NULL DEFAULT 0,
    "medium_count" INTEGER NOT NULL DEFAULT 0,
    "low_count" INTEGER NOT NULL DEFAULT 0,
    "info_count" INTEGER NOT NULL DEFAULT 0,
    "security_count" INTEGER NOT NULL DEFAULT 0,
    "secret_count" INTEGER NOT NULL DEFAULT 0,
    "vulnerability_count" INTEGER NOT NULL DEFAULT 0,
    "quality_count" INTEGER NOT NULL DEFAULT 0,
    "dependencies_scanned" INTEGER NOT NULL DEFAULT 0,
    "quality_metrics" JSONB NOT NULL DEFAULT '{}',
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repository_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_findings" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "scan_id" TEXT NOT NULL,
    "category" "FindingCategory" NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "rule_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "start_line" INTEGER NOT NULL,
    "start_column" INTEGER,
    "end_line" INTEGER,
    "end_column" INTEGER,
    "masked_evidence" TEXT,
    "fingerprint" TEXT NOT NULL,
    "confidence" "FindingConfidence" NOT NULL,
    "tool" "FindingTool" NOT NULL,
    "remediation" TEXT,
    "status" "FindingStatus" NOT NULL DEFAULT 'OPEN',
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scan_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "file_quality_metrics" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "relative_path" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "line_count" INTEGER NOT NULL,
    "function_count" INTEGER NOT NULL DEFAULT 0,
    "max_cyclomatic_complexity" INTEGER NOT NULL DEFAULT 0,
    "avg_cyclomatic_complexity" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "max_function_length" INTEGER NOT NULL DEFAULT 0,
    "max_nesting_depth" INTEGER NOT NULL DEFAULT 0,
    "max_parameter_count" INTEGER NOT NULL DEFAULT 0,
    "maintainability_index" DOUBLE PRECISION,
    "duplicate_block_count" INTEGER NOT NULL DEFAULT 0,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "file_quality_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "repository_scans_repository_id_created_at_idx" ON "repository_scans"("repository_id", "created_at");

-- CreateIndex
CREATE INDEX "repository_scans_status_idx" ON "repository_scans"("status");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_idx" ON "scan_findings"("repository_id");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_category_idx" ON "scan_findings"("repository_id", "category");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_severity_idx" ON "scan_findings"("repository_id", "severity");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_status_idx" ON "scan_findings"("repository_id", "status");

-- CreateIndex
CREATE INDEX "scan_findings_repository_id_tool_idx" ON "scan_findings"("repository_id", "tool");

-- CreateIndex
CREATE INDEX "scan_findings_scan_id_idx" ON "scan_findings"("scan_id");

-- CreateIndex
CREATE UNIQUE INDEX "scan_findings_repository_id_fingerprint_key" ON "scan_findings"("repository_id", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "file_quality_metrics_file_id_key" ON "file_quality_metrics"("file_id");

-- CreateIndex
CREATE INDEX "file_quality_metrics_repository_id_idx" ON "file_quality_metrics"("repository_id");

-- CreateIndex
CREATE INDEX "file_quality_metrics_repository_id_max_cyclomatic_complexit_idx" ON "file_quality_metrics"("repository_id", "max_cyclomatic_complexity");

-- CreateIndex
CREATE INDEX "file_quality_metrics_repository_id_maintainability_index_idx" ON "file_quality_metrics"("repository_id", "maintainability_index");

-- AddForeignKey
ALTER TABLE "repository_scans" ADD CONSTRAINT "repository_scans_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_findings" ADD CONSTRAINT "scan_findings_scan_id_fkey" FOREIGN KEY ("scan_id") REFERENCES "repository_scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_quality_metrics" ADD CONSTRAINT "file_quality_metrics_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_quality_metrics" ADD CONSTRAINT "file_quality_metrics_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "repository_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;
