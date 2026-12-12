import type { Prisma } from "@prisma/client";
import type { ScannerStageStatus, SecurityScanStatus } from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { logger } from "../../utils/logger.js";
import { resolveRepositoryStorageDir } from "../repository-ingestion/storage.service.js";
import { runCodeQualityAnalysis } from "./code-quality.service.js";
import { discoverAndParseDependencyManifests } from "./lockfile-parser.service.js";
import { runOsvDependencyScanner, type OsvFetchFn } from "./osv-scanner.service.js";
import { runSecretScannerOnFiles } from "./secret-scanner.service.js";
import { runSemgrepScanner, type ExecFileFn } from "./semgrep-scanner.service.js";
import type { NormalizedFindingDraft } from "./types.js";

export interface SecurityScanJobPayload {
  repositoryId: string;
  scanId: string;
}

export interface SecurityScanProcessorDeps {
  execFileImpl?: ExecFileFn;
  fetchImpl?: OsvFetchFn;
  useOsvCache?: boolean;
}

async function updateScanProgress(params: {
  repositoryId: string;
  scanId: string;
  status: SecurityScanStatus;
  progress: number;
  currentStage: string;
  startedAt?: Date;
}): Promise<void> {
  await prisma.$transaction([
    prisma.repository.updateMany({
      where: { id: params.repositoryId },
      data: { securityScanStatus: params.status },
    }),
    prisma.repositoryScan.update({
      where: { id: params.scanId },
      data: {
        status: params.status,
        progress: params.progress,
        currentStage: params.currentStage,
        ...(params.startedAt ? { startedAt: params.startedAt } : {}),
      },
    }),
  ]);
}

function summarizeFindings(findings: NormalizedFindingDraft[]) {
  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  let infoCount = 0;

  let securityCount = 0;
  let secretCount = 0;
  let vulnerabilityCount = 0;
  let qualityCount = 0;

  for (const f of findings) {
    if (f.severity === "CRITICAL") criticalCount += 1;
    else if (f.severity === "HIGH") highCount += 1;
    else if (f.severity === "MEDIUM") mediumCount += 1;
    else if (f.severity === "LOW") lowCount += 1;
    else infoCount += 1;

    if (f.category === "SECURITY") securityCount += 1;
    else if (f.category === "SECRET") secretCount += 1;
    else if (f.category === "DEPENDENCY_VULNERABILITY") vulnerabilityCount += 1;
    else qualityCount += 1;
  }

  return {
    totalFindings: findings.length,
    criticalCount,
    highCount,
    mediumCount,
    lowCount,
    infoCount,
    securityCount,
    secretCount,
    vulnerabilityCount,
    qualityCount,
  };
}

export async function processSecurityScanJob(
  payload: SecurityScanJobPayload,
  deps: SecurityScanProcessorDeps = {},
): Promise<void> {
  const { repositoryId, scanId } = payload;

  const repository = await prisma.repository.findUnique({
    where: { id: repositoryId },
    select: { id: true, status: true },
  });

  if (!repository || repository.status !== "COMPLETED") {
    logger.warn("Skipping security scan for missing or unready repository", {
      repositoryId,
      scanId,
    });
    return;
  }

  const repositoryRootDir = resolveRepositoryStorageDir(repositoryId);
  const startedAt = new Date();

  try {
    const repoFiles = await prisma.repositoryFile.findMany({
      where: { repositoryId, isAnalyzable: true },
      orderBy: { relativePath: "asc" },
      select: {
        id: true,
        relativePath: true,
        extension: true,
        language: true,
        lineCount: true,
      },
    });

    const scannerErrors: Record<string, string> = {};

    // 1. Semgrep static analysis
    await updateScanProgress({
      repositoryId,
      scanId,
      status: "RUNNING_SEMGREP",
      progress: 15,
      currentStage: "Running Semgrep static analysis",
      startedAt,
    });

    const semgrepResult = await runSemgrepScanner({
      repositoryRootDir,
      execFileImpl: deps.execFileImpl,
    });
    if (semgrepResult.errorMessage) {
      scannerErrors.semgrep = semgrepResult.errorMessage;
    }

    // 2. Deterministic secret detection
    await updateScanProgress({
      repositoryId,
      scanId,
      status: "SCANNING_SECRETS",
      progress: 40,
      currentStage: "Scanning repository files for hardcoded secrets",
    });

    const secretsResult = await runSecretScannerOnFiles({
      repositoryRootDir,
      files: repoFiles.map((f) => ({ relativePath: f.relativePath })),
    });
    if (secretsResult.errorMessage) {
      scannerErrors.secrets = secretsResult.errorMessage;
    }

    // 3. Dependency vulnerability scanning (Lockfiles + OSV.dev)
    await updateScanProgress({
      repositoryId,
      scanId,
      status: "SCANNING_DEPENDENCIES",
      progress: 65,
      currentStage: "Checking dependency manifests against OSV.dev",
    });

    const { dependencies } = await discoverAndParseDependencyManifests(repositoryRootDir);
    const osvResult = await runOsvDependencyScanner({
      dependencies,
      fetchImpl: deps.fetchImpl,
      useCache: deps.useOsvCache,
    });
    if (osvResult.errorMessage) {
      scannerErrors.osv = osvResult.errorMessage;
    }

    // 4. AST code quality metrics & normalized duplicate detection
    await updateScanProgress({
      repositoryId,
      scanId,
      status: "COMPUTING_QUALITY",
      progress: 85,
      currentStage: "Calculating code quality metrics and complexity hotspots",
    });

    const qualityResult = await runCodeQualityAnalysis({
      repositoryRootDir,
      files: repoFiles,
    });
    if (qualityResult.errorMessage) {
      scannerErrors.quality = qualityResult.errorMessage;
    }

    // Collect findings from all stages that completed cleanly
    const succeededTools = new Set<string>();
    const allFindings: NormalizedFindingDraft[] = [];

    if (semgrepResult.status === "COMPLETED") {
      succeededTools.add("SEMGREP");
      allFindings.push(...semgrepResult.findings);
    }
    if (secretsResult.status === "COMPLETED") {
      succeededTools.add("SECRET_SCANNER");
      allFindings.push(...secretsResult.findings);
    }
    if (osvResult.status === "COMPLETED") {
      succeededTools.add("OSV");
      allFindings.push(...osvResult.findings);
    }
    if (qualityResult.status === "COMPLETED") {
      succeededTools.add("CODE_QUALITY");
      allFindings.push(...qualityResult.findings);
    }

    // Determine final overall scan status carefully:
    // Never mark COMPLETED if any scanner failed or was skipped/unavailable
    const stageStatuses: ScannerStageStatus[] = [
      semgrepResult.status,
      secretsResult.status,
      osvResult.status,
      qualityResult.status,
    ];
    const completedCount = stageStatuses.filter((s) => s === "COMPLETED").length;

    let finalStatus: SecurityScanStatus = "COMPLETED";
    if (completedCount === 0) {
      finalStatus = "FAILED";
    } else if (completedCount < stageStatuses.length) {
      finalStatus = "PARTIAL";
    }

    const summaryStats = summarizeFindings(allFindings);
    const completedAt = new Date();

    await prisma.$transaction(async (tx) => {
      const activeFingerprints = allFindings.map((f) => f.fingerprint);

      // Reconcile stale OPEN findings strictly for tools that succeeded on this scan run
      if (succeededTools.size > 0) {
        await tx.scanFinding.deleteMany({
          where: {
            repositoryId,
            tool: {
              in: [...succeededTools] as Array<
                "SEMGREP" | "SECRET_SCANNER" | "OSV" | "CODE_QUALITY"
              >,
            },
            status: "OPEN",
            ...(activeFingerprints.length > 0
              ? { fingerprint: { notIn: activeFingerprints } }
              : {}),
          },
        });
      }

      // Preserve user-triaged finding statuses (CONFIRMED/FIXED/IGNORED) while updating metadata & latest scanId
      for (const finding of allFindings) {
        await tx.scanFinding.upsert({
          where: {
            repositoryId_fingerprint: {
              repositoryId,
              fingerprint: finding.fingerprint,
            },
          },
          create: {
            repositoryId,
            scanId,
            category: finding.category,
            severity: finding.severity,
            title: finding.title,
            description: finding.description,
            ruleId: finding.ruleId,
            relativePath: finding.relativePath,
            startLine: finding.startLine,
            startColumn: finding.startColumn ?? null,
            endLine: finding.endLine ?? null,
            endColumn: finding.endColumn ?? null,
            maskedEvidence: finding.maskedEvidence,
            fingerprint: finding.fingerprint,
            confidence: finding.confidence,
            tool: finding.tool,
            remediation: finding.remediation,
            status: "OPEN",
            metadata: (finding.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          },
          update: {
            scanId,
            severity: finding.severity,
            title: finding.title,
            description: finding.description,
            relativePath: finding.relativePath,
            startLine: finding.startLine,
            startColumn: finding.startColumn ?? null,
            endLine: finding.endLine ?? null,
            endColumn: finding.endColumn ?? null,
            maskedEvidence: finding.maskedEvidence,
            confidence: finding.confidence,
            remediation: finding.remediation,
            metadata: (finding.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        });
      }

      if (qualityResult.status === "COMPLETED") {
        await tx.fileQualityMetric.deleteMany({ where: { repositoryId } });
        if (qualityResult.fileMetrics.length > 0) {
          for (let i = 0; i < qualityResult.fileMetrics.length; i += 250) {
            const slice = qualityResult.fileMetrics.slice(i, i + 250);
            await tx.fileQualityMetric.createMany({
              data: slice.map((m) => ({
                repositoryId,
                fileId: m.fileId,
                relativePath: m.relativePath,
                language: m.language,
                lineCount: m.lineCount,
                functionCount: m.functionCount,
                maxCyclomaticComplexity: m.maxCyclomaticComplexity,
                avgCyclomaticComplexity: m.avgCyclomaticComplexity,
                maxFunctionLength: m.maxFunctionLength,
                maxNestingDepth: m.maxNestingDepth,
                maxParameterCount: m.maxParameterCount,
                maintainabilityIndex: m.maintainabilityIndex,
                duplicateBlockCount: m.duplicateBlockCount,
                details: m.details as unknown as Prisma.InputJsonValue,
              })),
            });
          }
        }
      }

      await tx.repository.updateMany({
        where: { id: repositoryId },
        data: { securityScanStatus: finalStatus },
      });

      await tx.repositoryScan.update({
        where: { id: scanId },
        data: {
          status: finalStatus,
          progress: 100,
          currentStage:
            finalStatus === "COMPLETED"
              ? "Security and quality scan completed"
              : finalStatus === "PARTIAL"
                ? "Completed with partial scanner coverage"
                : "Scan failed across all scanners",
          semgrepStatus: semgrepResult.status,
          secretsStatus: secretsResult.status,
          osvStatus: osvResult.status,
          qualityStatus: qualityResult.status,
          scannerErrors: scannerErrors as Prisma.InputJsonValue,
          ...summaryStats,
          dependenciesScanned: osvResult.dependenciesScanned,
          qualityMetrics: (qualityResult.rollup ?? {}) as unknown as Prisma.InputJsonValue,
          completedAt,
        },
      });
    });

    logger.info("Repository security scan finished", {
      repositoryId,
      scanId,
      status: finalStatus,
      totalFindings: summaryStats.totalFindings,
      dependenciesScanned: osvResult.dependenciesScanned,
      semgrepStatus: semgrepResult.status,
      osvStatus: osvResult.status,
    });
  } catch (error) {
    const safeMessage = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    const completedAt = new Date();

    await prisma.$transaction([
      prisma.repository.updateMany({
        where: { id: repositoryId },
        data: { securityScanStatus: "FAILED" },
      }),
      prisma.repositoryScan.updateMany({
        where: { id: scanId },
        data: {
          status: "FAILED",
          progress: 100,
          currentStage: "Scan aborted due to internal error",
          errorMessage: safeMessage,
          completedAt,
        },
      }),
    ]);

    logger.error("Repository security scan failed", {
      repositoryId,
      scanId,
      error: safeMessage,
    });

    throw error;
  }
}
