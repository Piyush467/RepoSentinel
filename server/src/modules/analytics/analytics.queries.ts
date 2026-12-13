import { prisma } from "../../config/prisma.js";
import { AppError } from "../../utils/app-error.js";
import { computeRepositoryHealthScore, type RepositoryHealthInput } from "./analytics.metrics.js";
import type { RepositoryHealthScore } from "@reposentinel/shared";

export const HEALTH_ACTIVE_SECURITY_STATUSES = ["OPEN", "CONFIRMED"] as const;
export const COMPLETED_LIKE_STATUSES = ["COMPLETED", "PARTIAL"] as const;

export async function assertOwnedRepositoryRecord(ownerId: string, repositoryId: string) {
  const repo = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      name: true,
      fullName: true,
      status: true,
      codeIntelligenceStatus: true,
      securityScanStatus: true,
      ragIndexStatus: true,
      totalFiles: true,
      eligibleFiles: true,
      totalSourceSizeBytes: true,
      languageStats: true,
      ingestionStartedAt: true,
      ingestionCompletedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!repo) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }

  return repo;
}

export async function getOwnedRepositoriesBasic(ownerId: string, repositoryId?: string) {
  const repos = await prisma.repository.findMany({
    where: {
      ownerId,
      ...(repositoryId ? { id: repositoryId } : {}),
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      fullName: true,
      status: true,
      codeIntelligenceStatus: true,
      securityScanStatus: true,
      ragIndexStatus: true,
      totalFiles: true,
      eligibleFiles: true,
      totalSourceSizeBytes: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (repositoryId && repos.length === 0) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }

  return repos;
}

/**
 * Batch-computes deterministic RepositoryHealthScore across one or all owned repositories
 * without N+1 per-repository query loops.
 */
export async function computeOwnedRepositoriesHealth(
  ownerId: string,
  repositoryId?: string,
): Promise<RepositoryHealthScore[]> {
  const repos = await getOwnedRepositoriesBasic(ownerId, repositoryId);
  if (repos.length === 0) return [];

  const repoIds = repos.map((r) => r.id);

  const [
    completedScans,
    openSecurityGroups,
    qualityAggRows,
    highComplexityGroups,
    latestCiRuns,
    depGroups,
    completedReviews,
  ] = await Promise.all([
    prisma.repositoryScan.findMany({
      where: {
        repositoryId: { in: repoIds },
        status: { in: ["COMPLETED", "PARTIAL"] },
      },
      distinct: ["repositoryId"],
      orderBy: { createdAt: "desc" },
      select: { repositoryId: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["repositoryId", "severity"],
      where: {
        repositoryId: { in: repoIds },
        status: { in: ["OPEN", "CONFIRMED"] },
      },
      _count: { _all: true },
    }),
    prisma.fileQualityMetric.groupBy({
      by: ["repositoryId"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
      _avg: { maintainabilityIndex: true },
      _sum: { duplicateBlockCount: true },
    }),
    prisma.fileQualityMetric.groupBy({
      by: ["repositoryId"],
      where: {
        repositoryId: { in: repoIds },
        maxCyclomaticComplexity: { gte: 15 },
      },
      _count: { _all: true },
    }),
    prisma.codeIntelligenceRun.findMany({
      where: {
        repositoryId: { in: repoIds },
        status: { in: ["COMPLETED", "PARTIAL"] },
      },
      distinct: ["repositoryId"],
      orderBy: { createdAt: "desc" },
      select: {
        repositoryId: true,
        cycleCount: true,
      },
    }),
    prisma.codeDependency.groupBy({
      by: ["repositoryId", "resolutionStatus"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
    }),
    prisma.codeReview.findMany({
      where: {
        repositoryId: { in: repoIds },
        ownerId,
        status: "COMPLETED",
      },
      distinct: ["repositoryId"],
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        repositoryId: true,
      },
    }),
  ]);

  const latestReviewIds = completedReviews.map((r) => r.id);
  const openReviewGroups =
    latestReviewIds.length > 0
      ? await prisma.reviewFinding.groupBy({
          by: ["repositoryId", "severity"],
          where: {
            reviewId: { in: latestReviewIds },
            status: "OPEN",
          },
          _count: { _all: true },
        })
      : [];

  const scanSet = new Set(completedScans.map((s) => s.repositoryId));
  const reviewRepoSet = new Set(completedReviews.map((r) => r.repositoryId));

  const secByRepo = new Map<string, RepositoryHealthInput["openSecurityBySeverity"]>();
  for (const row of openSecurityGroups) {
    const entry = secByRepo.get(row.repositoryId) ?? { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    if (
      row.severity === "CRITICAL" ||
      row.severity === "HIGH" ||
      row.severity === "MEDIUM" ||
      row.severity === "LOW"
    ) {
      entry[row.severity] = row._count._all;
    }
    secByRepo.set(row.repositoryId, entry);
  }

  const qualityByRepo = new Map<
    string,
    { measuredFiles: number; avgMaintainabilityIndex: number | null; totalDuplicateBlocks: number }
  >();
  for (const row of qualityAggRows) {
    qualityByRepo.set(row.repositoryId, {
      measuredFiles: row._count._all,
      avgMaintainabilityIndex: row._avg.maintainabilityIndex ?? null,
      totalDuplicateBlocks: row._sum.duplicateBlockCount ?? 0,
    });
  }

  const highComplexByRepo = new Map<string, number>();
  for (const row of highComplexityGroups) {
    highComplexByRepo.set(row.repositoryId, row._count._all);
  }

  const ciByRepo = new Map<string, { cycleCount: number }>();
  for (const row of latestCiRuns) {
    ciByRepo.set(row.repositoryId, { cycleCount: row.cycleCount });
  }

  const depsByRepo = new Map<string, { total: number; unresolved: number }>();
  for (const row of depGroups) {
    const cur = depsByRepo.get(row.repositoryId) ?? { total: 0, unresolved: 0 };
    cur.total += row._count._all;
    if (row.resolutionStatus === "UNRESOLVED") {
      cur.unresolved += row._count._all;
    }
    depsByRepo.set(row.repositoryId, cur);
  }

  const revFindingsByRepo = new Map<string, RepositoryHealthInput["openReviewBySeverity"]>();
  for (const row of openReviewGroups) {
    const entry = revFindingsByRepo.get(row.repositoryId) ?? {
      CRITICAL: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
    };
    if (
      row.severity === "CRITICAL" ||
      row.severity === "HIGH" ||
      row.severity === "MEDIUM" ||
      row.severity === "LOW"
    ) {
      entry[row.severity] = row._count._all;
    }
    revFindingsByRepo.set(row.repositoryId, entry);
  }

  return repos.map((repo) => {
    const q = qualityByRepo.get(repo.id);
    const ci = ciByRepo.get(repo.id);
    const deps = depsByRepo.get(repo.id);

    return computeRepositoryHealthScore({
      repositoryId: repo.id,
      repositoryName: repo.name,
      fullName: repo.fullName,
      ingestionStatus: repo.status,
      codeIntelligenceStatus: repo.codeIntelligenceStatus,
      securityScanStatus: repo.securityScanStatus,
      ragIndexStatus: repo.ragIndexStatus,
      updatedAt: repo.updatedAt,
      hasCompletedSecurityScan: scanSet.has(repo.id),
      hasCompletedCodeReview: reviewRepoSet.has(repo.id),
      openSecurityBySeverity: secByRepo.get(repo.id) ?? {
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
      },
      qualitySummary: {
        measuredFiles: q?.measuredFiles ?? 0,
        avgMaintainabilityIndex: q?.avgMaintainabilityIndex ?? null,
        highComplexityFiles: highComplexByRepo.get(repo.id) ?? 0,
        totalDuplicateBlocks: q?.totalDuplicateBlocks ?? 0,
      },
      codeIntelSummary: {
        hasAnalysis: Boolean(ci),
        totalDependencies: deps?.total ?? 0,
        unresolvedDependencies: deps?.unresolved ?? 0,
        cycleCount: ci?.cycleCount ?? 0,
      },
      openReviewBySeverity: revFindingsByRepo.get(repo.id) ?? {
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
      },
    });
  });
}
