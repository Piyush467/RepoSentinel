import type { Prisma } from "@prisma/client";
import type {
  FileQualityMetricItem,
  FindingCategory,
  FindingSeverity,
  FindingsQuery,
  FindingStatus,
  PaginatedScanFindings,
  QualityRollupMetrics,
  QualitySummaryPayload,
  RepositoryScanSummary,
  ScanFindingItem,
  SecurityScanStatus,
  SecuritySummaryPayload,
} from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { enqueueSecurityScanJob } from "../../queues/security-analysis.queue.js";
import { AppError } from "../../utils/app-error.js";

const ACTIVE_SCAN_STATUSES = new Set<SecurityScanStatus>([
  "PENDING",
  "RUNNING_SEMGREP",
  "SCANNING_SECRETS",
  "SCANNING_DEPENDENCIES",
  "COMPUTING_QUALITY",
]);

const SCAN_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  bullJobId: true,
  status: true,
  progress: true,
  currentStage: true,
  semgrepStatus: true,
  secretsStatus: true,
  osvStatus: true,
  qualityStatus: true,
  scannerErrors: true,
  totalFindings: true,
  criticalCount: true,
  highCount: true,
  mediumCount: true,
  lowCount: true,
  infoCount: true,
  securityCount: true,
  secretCount: true,
  vulnerabilityCount: true,
  qualityCount: true,
  dependenciesScanned: true,
  qualityMetrics: true,
  errorMessage: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedScan = Prisma.RepositoryScanGetPayload<{
  select: typeof SCAN_PUBLIC_SELECT;
}>;

const FINDING_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  scanId: true,
  category: true,
  severity: true,
  title: true,
  description: true,
  ruleId: true,
  relativePath: true,
  startLine: true,
  startColumn: true,
  endLine: true,
  endColumn: true,
  maskedEvidence: true,
  fingerprint: true,
  confidence: true,
  tool: true,
  remediation: true,
  status: true,
  metadata: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedFinding = Prisma.ScanFindingGetPayload<{
  select: typeof FINDING_PUBLIC_SELECT;
}>;

const QUALITY_METRIC_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  fileId: true,
  relativePath: true,
  language: true,
  lineCount: true,
  functionCount: true,
  maxCyclomaticComplexity: true,
  avgCyclomaticComplexity: true,
  maxFunctionLength: true,
  maxNestingDepth: true,
  maxParameterCount: true,
  maintainabilityIndex: true,
  duplicateBlockCount: true,
} as const;

type SelectedQualityMetric = Prisma.FileQualityMetricGetPayload<{
  select: typeof QUALITY_METRIC_PUBLIC_SELECT;
}>;

function toScannerErrorsRecord(raw: Prisma.JsonValue): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") {
      result[k] = v;
    }
  }
  return result;
}

function toQualityRollup(raw: Prisma.JsonValue): QualityRollupMetrics | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.analyzedFileCount !== "number") return null;
  return candidate as unknown as QualityRollupMetrics;
}

function toScanSummary(scan: SelectedScan): RepositoryScanSummary {
  return {
    id: scan.id,
    repositoryId: scan.repositoryId,
    bullJobId: scan.bullJobId,
    status: scan.status,
    progress: scan.progress,
    currentStage: scan.currentStage,
    semgrepStatus: scan.semgrepStatus,
    secretsStatus: scan.secretsStatus,
    osvStatus: scan.osvStatus,
    qualityStatus: scan.qualityStatus,
    scannerErrors: toScannerErrorsRecord(scan.scannerErrors),
    totalFindings: scan.totalFindings,
    criticalCount: scan.criticalCount,
    highCount: scan.highCount,
    mediumCount: scan.mediumCount,
    lowCount: scan.lowCount,
    infoCount: scan.infoCount,
    securityCount: scan.securityCount,
    secretCount: scan.secretCount,
    vulnerabilityCount: scan.vulnerabilityCount,
    qualityCount: scan.qualityCount,
    dependenciesScanned: scan.dependenciesScanned,
    qualityMetrics: toQualityRollup(scan.qualityMetrics),
    errorMessage: scan.errorMessage,
    startedAt: scan.startedAt ? scan.startedAt.toISOString() : null,
    completedAt: scan.completedAt ? scan.completedAt.toISOString() : null,
    createdAt: scan.createdAt.toISOString(),
    updatedAt: scan.updatedAt.toISOString(),
  };
}

function toFindingItem(item: SelectedFinding): ScanFindingItem {
  return {
    id: item.id,
    repositoryId: item.repositoryId,
    scanId: item.scanId,
    category: item.category,
    severity: item.severity,
    title: item.title,
    description: item.description,
    ruleId: item.ruleId,
    relativePath: item.relativePath,
    startLine: item.startLine,
    startColumn: item.startColumn,
    endLine: item.endLine,
    endColumn: item.endColumn,
    maskedEvidence: item.maskedEvidence,
    fingerprint: item.fingerprint,
    confidence: item.confidence,
    tool: item.tool,
    remediation: item.remediation,
    status: item.status,
    metadata:
      item.metadata && typeof item.metadata === "object" && !Array.isArray(item.metadata)
        ? (item.metadata as Record<string, unknown>)
        : null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function toQualityMetricItem(item: SelectedQualityMetric): FileQualityMetricItem {
  return {
    id: item.id,
    repositoryId: item.repositoryId,
    fileId: item.fileId,
    relativePath: item.relativePath,
    language: item.language,
    lineCount: item.lineCount,
    functionCount: item.functionCount,
    maxCyclomaticComplexity: item.maxCyclomaticComplexity,
    avgCyclomaticComplexity: item.avgCyclomaticComplexity,
    maxFunctionLength: item.maxFunctionLength,
    maxNestingDepth: item.maxNestingDepth,
    maxParameterCount: item.maxParameterCount,
    maintainabilityIndex: item.maintainabilityIndex,
    duplicateBlockCount: item.duplicateBlockCount,
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      status: true,
    },
  });

  if (!repository) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }

  return repository;
}

export async function triggerOwnedRepositoryScan(
  ownerId: string,
  repositoryId: string,
): Promise<{ scan: RepositoryScanSummary; alreadyRunning: boolean }> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must complete before running static security scans",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  const latestScan = await prisma.repositoryScan.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: SCAN_PUBLIC_SELECT,
  });

  if (latestScan && ACTIVE_SCAN_STATUSES.has(latestScan.status)) {
    return {
      scan: toScanSummary(latestScan),
      alreadyRunning: true,
    };
  }

  const createdScan = await prisma.$transaction(async (tx) => {
    await tx.repository.update({
      where: { id: repositoryId },
      data: { securityScanStatus: "PENDING" },
    });

    return tx.repositoryScan.create({
      data: {
        repositoryId,
        status: "PENDING",
        progress: 0,
        currentStage: "Queued for static analysis and security scan",
      },
      select: SCAN_PUBLIC_SELECT,
    });
  });

  try {
    const bullJobId = await enqueueSecurityScanJob({
      repositoryId,
      scanId: createdScan.id,
    });

    const updated = await prisma.repositoryScan.update({
      where: { id: createdScan.id },
      data: { bullJobId },
      select: SCAN_PUBLIC_SELECT,
    });

    return {
      scan: toScanSummary(updated),
      alreadyRunning: false,
    };
  } catch {
    await prisma.$transaction([
      prisma.repositoryScan.update({
        where: { id: createdScan.id },
        data: {
          status: "FAILED",
          progress: 100,
          errorMessage: "Failed to enqueue security scan job onto Redis/BullMQ.",
          completedAt: new Date(),
        },
      }),
      prisma.repository.update({
        where: { id: repositoryId },
        data: { securityScanStatus: "FAILED" },
      }),
    ]);

    throw new AppError({
      message: "Security scan queue is currently unavailable. Verify Redis is running.",
      statusCode: 503,
      code: "SECURITY_QUEUE_UNAVAILABLE",
    });
  }
}

export async function listOwnedRepositoryScans(
  ownerId: string,
  repositoryId: string,
): Promise<{ repositoryId: string; scans: RepositoryScanSummary[] }> {
  await assertOwnedRepository(ownerId, repositoryId);

  const scans = await prisma.repositoryScan.findMany({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    take: 25,
    select: SCAN_PUBLIC_SELECT,
  });

  return {
    repositoryId,
    scans: scans.map(toScanSummary),
  };
}

export async function getOwnedRepositoryScanDetail(
  ownerId: string,
  repositoryId: string,
  scanId: string,
): Promise<RepositoryScanSummary> {
  await assertOwnedRepository(ownerId, repositoryId);

  const scan = await prisma.repositoryScan.findFirst({
    where: { id: scanId, repositoryId },
    select: SCAN_PUBLIC_SELECT,
  });

  if (!scan) {
    throw new AppError({
      message: "Security scan not found",
      statusCode: 404,
      code: "SCAN_NOT_FOUND",
    });
  }

  return toScanSummary(scan);
}

export async function listOwnedRepositoryFindings(
  ownerId: string,
  repositoryId: string,
  query: FindingsQuery,
): Promise<PaginatedScanFindings> {
  await assertOwnedRepository(ownerId, repositoryId);

  const where: Prisma.ScanFindingWhereInput = {
    repositoryId,
    ...(query.category ? { category: query.category } : {}),
    ...(query.severity ? { severity: query.severity } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.tool ? { tool: query.tool } : {}),
    ...(query.filePath ? { relativePath: { contains: query.filePath, mode: "insensitive" } } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { description: { contains: query.search, mode: "insensitive" } },
            { ruleId: { contains: query.search, mode: "insensitive" } },
            { relativePath: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await prisma.$transaction([
    prisma.scanFinding.count({ where }),
    prisma.scanFinding.findMany({
      where,
      orderBy: [{ severity: "asc" }, { startLine: "asc" }, { createdAt: "desc" }],
      skip,
      take: query.limit,
      select: FINDING_PUBLIC_SELECT,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

  return {
    items: rows.map(toFindingItem),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems: total,
      totalPages,
    },
  };
}

export async function getOwnedFindingDetail(
  ownerId: string,
  repositoryId: string,
  findingId: string,
): Promise<ScanFindingItem> {
  await assertOwnedRepository(ownerId, repositoryId);

  const finding = await prisma.scanFinding.findFirst({
    where: { id: findingId, repositoryId },
    select: FINDING_PUBLIC_SELECT,
  });

  if (!finding) {
    throw new AppError({
      message: "Finding not found",
      statusCode: 404,
      code: "FINDING_NOT_FOUND",
    });
  }

  return toFindingItem(finding);
}

export async function updateOwnedFindingStatus(
  ownerId: string,
  repositoryId: string,
  findingId: string,
  status: FindingStatus,
): Promise<ScanFindingItem> {
  await assertOwnedRepository(ownerId, repositoryId);

  const existing = await prisma.scanFinding.findFirst({
    where: { id: findingId, repositoryId },
    select: { id: true },
  });

  if (!existing) {
    throw new AppError({
      message: "Finding not found",
      statusCode: 404,
      code: "FINDING_NOT_FOUND",
    });
  }

  const updated = await prisma.scanFinding.update({
    where: { id: existing.id },
    data: { status },
    select: FINDING_PUBLIC_SELECT,
  });

  return toFindingItem(updated);
}

export async function getOwnedSecuritySummary(
  ownerId: string,
  repositoryId: string,
): Promise<SecuritySummaryPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const [latestScan, severityGroups, categoryGroups, statusGroups] = await Promise.all([
    prisma.repositoryScan.findFirst({
      where: { repositoryId },
      orderBy: { createdAt: "desc" },
      select: SCAN_PUBLIC_SELECT,
    }),
    prisma.scanFinding.groupBy({
      by: ["severity"],
      where: { repositoryId, status: { in: ["OPEN", "CONFIRMED"] } },
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["category"],
      where: { repositoryId, status: { in: ["OPEN", "CONFIRMED"] } },
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["status"],
      where: { repositoryId },
      _count: { _all: true },
    }),
  ]);

  const severityCounts: Record<FindingSeverity, number> = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    INFO: 0,
  };
  for (const row of severityGroups) {
    severityCounts[row.severity] = row._count._all;
  }

  const categoryCounts: Record<FindingCategory, number> = {
    SECURITY: 0,
    SECRET: 0,
    DEPENDENCY_VULNERABILITY: 0,
    CODE_QUALITY: 0,
  };
  for (const row of categoryGroups) {
    categoryCounts[row.category] = row._count._all;
  }

  const statusCounts: Record<FindingStatus, number> = {
    OPEN: 0,
    CONFIRMED: 0,
    FIXED: 0,
    IGNORED: 0,
  };
  for (const row of statusGroups) {
    statusCounts[row.status] = row._count._all;
  }

  const openFindingsTotal = statusCounts.OPEN + statusCounts.CONFIRMED;

  return {
    repositoryId,
    hasScan: Boolean(latestScan),
    latestScan: latestScan ? toScanSummary(latestScan) : null,
    openFindingsTotal,
    severityCounts,
    categoryCounts,
    statusCounts,
  };
}

export async function getOwnedQualitySummary(
  ownerId: string,
  repositoryId: string,
): Promise<QualitySummaryPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const [latestScan, hotspotFiles] = await Promise.all([
    prisma.repositoryScan.findFirst({
      where: { repositoryId },
      orderBy: { createdAt: "desc" },
      select: SCAN_PUBLIC_SELECT,
    }),
    prisma.fileQualityMetric.findMany({
      where: { repositoryId },
      orderBy: [
        { maxCyclomaticComplexity: "desc" },
        { maxFunctionLength: "desc" },
        { lineCount: "desc" },
      ],
      take: 30,
      select: QUALITY_METRIC_PUBLIC_SELECT,
    }),
  ]);

  return {
    repositoryId,
    hasScan: Boolean(latestScan),
    latestScan: latestScan ? toScanSummary(latestScan) : null,
    metrics: latestScan ? toQualityRollup(latestScan.qualityMetrics) : null,
    hotspotFiles: hotspotFiles.map(toQualityMetricItem),
  };
}
