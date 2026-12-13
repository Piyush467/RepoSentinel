import type { Prisma } from "@prisma/client";
import type {
  AnalyticsActivityItem,
  AnalyticsFilterQuery,
  CodeReviewAnalyticsSummaryPayload,
  CodeReviewAnalyticsTrendsPayload,
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  FindingTool,
  GlobalAnalyticsOverviewPayload,
  HealthBand,
  PaginationMeta,
  PatchValidationStatus,
  RefactorComplexityRisk,
  RepositoryAnalyticsHistoryPayload,
  RepositoryAnalyticsPayload,
  RepositoryHealthScore,
  ReviewFindingCategory,
  ReviewFindingStatus,
  SecurityAnalyticsFindingsQuery,
  SecurityAnalyticsSummaryPayload,
  SecurityAnalyticsTrendsPayload,
} from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { formatPeriodBucket } from "./analytics.metrics.js";
import {
  assertOwnedRepositoryRecord,
  computeOwnedRepositoriesHealth,
  getOwnedRepositoriesBasic,
} from "./analytics.queries.js";

const ALL_SEVERITIES: FindingSeverity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
const ALL_FINDING_CATEGORIES: FindingCategory[] = [
  "SECURITY",
  "SECRET",
  "DEPENDENCY_VULNERABILITY",
  "CODE_QUALITY",
];
const ALL_FINDING_STATUSES: FindingStatus[] = ["OPEN", "CONFIRMED", "FIXED", "IGNORED"];
const ALL_FINDING_TOOLS: FindingTool[] = ["SEMGREP", "SECRET_SCANNER", "OSV", "CODE_QUALITY"];
const ALL_REVIEW_CATEGORIES: ReviewFindingCategory[] = [
  "BUG",
  "SECURITY",
  "PERFORMANCE",
  "ERROR_HANDLING",
  "MAINTAINABILITY",
  "DUPLICATION",
  "ARCHITECTURE",
  "TYPE_SAFETY",
];
const ALL_REVIEW_STATUSES: ReviewFindingStatus[] = ["OPEN", "ACCEPTED", "DISMISSED", "RESOLVED"];
const ALL_RISK_LEVELS: RefactorComplexityRisk[] = ["LOW", "MEDIUM", "HIGH"];
const ALL_PATCH_STATUSES: PatchValidationStatus[] = [
  "VALID",
  "SYNTAX_INVALID",
  "STALE",
  "REJECTED",
];

function buildDateFilter(fromRaw?: string, toRaw?: string): Prisma.DateTimeFilter | undefined {
  if (!fromRaw && !toRaw) return undefined;
  return {
    ...(fromRaw ? { gte: new Date(fromRaw) } : {}),
    ...(toRaw ? { lte: new Date(toRaw) } : {}),
  };
}

function buildPaginationMeta(page: number, limit: number, totalItems: number): PaginationMeta {
  return {
    page,
    limit,
    totalItems,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
  };
}

export async function getOwnedRepositoriesHealth(
  ownerId: string,
): Promise<RepositoryHealthScore[]> {
  return computeOwnedRepositoriesHealth(ownerId);
}

export async function getGlobalAnalyticsActivity(
  ownerId: string,
  limit = 20,
): Promise<AnalyticsActivityItem[]> {
  const repos = await getOwnedRepositoriesBasic(ownerId);
  if (repos.length === 0) return [];

  const repoMap = new Map(repos.map((r) => [r.id, r]));
  const repoIds = repos.map((r) => r.id);

  const [ciRuns, secScans, idxRuns, reviews] = await Promise.all([
    prisma.codeIntelligenceRun.findMany({
      where: { repositoryId: { in: repoIds } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        repositoryId: true,
        status: true,
        symbolCount: true,
        dependencyCount: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.repositoryScan.findMany({
      where: { repositoryId: { in: repoIds } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        repositoryId: true,
        status: true,
        totalFindings: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.indexingRun.findMany({
      where: { repositoryId: { in: repoIds } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        repositoryId: true,
        status: true,
        totalChunks: true,
        embeddedChunks: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.codeReview.findMany({
      where: { repositoryId: { in: repoIds }, ownerId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        repositoryId: true,
        scope: true,
        status: true,
        findingsCount: true,
        completedAt: true,
        createdAt: true,
      },
    }),
  ]);

  const events: AnalyticsActivityItem[] = [];

  for (const repo of repos.slice(0, limit)) {
    events.push({
      id: `repo-${repo.id}`,
      type: "REPOSITORY",
      repositoryId: repo.id,
      repositoryName: repo.name,
      title: `Repository ${repo.fullName}`,
      status: repo.status,
      timestamp: repo.createdAt.toISOString(),
      details: `${repo.eligibleFiles} eligible / ${repo.totalFiles} total file(s)`,
    });
  }

  for (const run of ciRuns) {
    const repo = repoMap.get(run.repositoryId);
    if (!repo) continue;
    events.push({
      id: `ci-${run.id}`,
      type: "CODE_INTELLIGENCE",
      repositoryId: run.repositoryId,
      repositoryName: repo.name,
      title: "AST & Dependency Analysis",
      status: run.status,
      timestamp: (run.completedAt ?? run.createdAt).toISOString(),
      details: `${run.symbolCount} symbol(s), ${run.dependencyCount} dependency edge(s)`,
    });
  }

  for (const scan of secScans) {
    const repo = repoMap.get(scan.repositoryId);
    if (!repo) continue;
    events.push({
      id: `scan-${scan.id}`,
      type: "SECURITY_SCAN",
      repositoryId: scan.repositoryId,
      repositoryName: repo.name,
      title: "Security & Quality Scan",
      status: scan.status,
      timestamp: (scan.completedAt ?? scan.createdAt).toISOString(),
      details: `${scan.totalFindings} finding(s) recorded by scan`,
    });
  }

  for (const run of idxRuns) {
    const repo = repoMap.get(run.repositoryId);
    if (!repo) continue;
    events.push({
      id: `rag-${run.id}`,
      type: "RAG_INDEX",
      repositoryId: run.repositoryId,
      repositoryName: repo.name,
      title: "RAG Embedding Indexing",
      status: run.status,
      timestamp: (run.completedAt ?? run.createdAt).toISOString(),
      details: `${run.totalChunks} chunk(s), ${run.embeddedChunks} embedded`,
    });
  }

  for (const review of reviews) {
    const repo = repoMap.get(review.repositoryId);
    if (!repo) continue;
    events.push({
      id: `review-${review.id}`,
      type: "CODE_REVIEW",
      repositoryId: review.repositoryId,
      repositoryName: repo.name,
      title: `AI Code Review (${review.scope})`,
      status: review.status,
      timestamp: (review.completedAt ?? review.createdAt).toISOString(),
      details: `${review.findingsCount} finding(s)`,
    });
  }

  return events
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limit);
}

export async function getGlobalAnalyticsOverview(
  ownerId: string,
): Promise<GlobalAnalyticsOverviewPayload> {
  const repos = await getOwnedRepositoriesBasic(ownerId);
  const repoIds = repos.map((r) => r.id);
  const repoNameMap = new Map(repos.map((r) => [r.id, r.name]));

  if (repos.length === 0) {
    return {
      kpis: {
        totalRepositories: 0,
        analyzedRepositories: 0,
        totalSourceFiles: 0,
        totalIndexedChunks: 0,
        securityFindingsTotal: 0,
        securityFindingsOpen: 0,
        securityFindingsResolved: 0,
        securityCriticalHighOpen: 0,
        codeReviewSessionsTotal: 0,
        codeReviewSessionsCompleted: 0,
        reviewFindingsHistoricalTotal: 0,
        reviewFindingsUniqueCurrentTotal: 0,
        reviewFindingsUniqueCurrentOpen: 0,
      },
      healthSummary: {
        scoredRepositoryCount: 0,
        insufficientDataCount: 0,
        averageScore: null,
        distribution: {
          HEALTHY: 0,
          MODERATE: 0,
          ATTENTION: 0,
          INSUFFICIENT_DATA: 0,
        },
      },
      repositoriesRequiringAttention: [],
      recentSecurityFindings: [],
      recentCodeReviews: [],
      recentActivity: [],
      latestPipelineStatuses: [],
    };
  }

  const [
    healthScores,
    chunkAgg,
    securityStatusGroups,
    criticalHighOpenCount,
    reviewStatusGroups,
    reviewFindingsHistoricalTotal,
    latestCompletedReviews,
    recentSecurityRows,
    recentReviewRows,
    recentActivity,
  ] = await Promise.all([
    computeOwnedRepositoriesHealth(ownerId),
    prisma.embeddingIndex.aggregate({
      where: { repositoryId: { in: repoIds } },
      _sum: { indexedChunkCount: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["status"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
    }),
    prisma.scanFinding.count({
      where: {
        repositoryId: { in: repoIds },
        status: { in: ["OPEN", "CONFIRMED"] },
        severity: { in: ["CRITICAL", "HIGH"] },
      },
    }),
    prisma.codeReview.groupBy({
      by: ["status"],
      where: { repositoryId: { in: repoIds }, ownerId },
      _count: { _all: true },
    }),
    prisma.reviewFinding.count({
      where: { repositoryId: { in: repoIds } },
    }),
    prisma.codeReview.findMany({
      where: { repositoryId: { in: repoIds }, ownerId, status: "COMPLETED" },
      distinct: ["repositoryId"],
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
      select: { id: true },
    }),
    prisma.scanFinding.findMany({
      where: { repositoryId: { in: repoIds } },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        repositoryId: true,
        title: true,
        severity: true,
        category: true,
        status: true,
        relativePath: true,
        startLine: true,
        createdAt: true,
      },
    }),
    prisma.codeReview.findMany({
      where: { repositoryId: { in: repoIds }, ownerId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        repositoryId: true,
        scope: true,
        status: true,
        findingsCount: true,
        recommendationsCount: true,
        createdAt: true,
        completedAt: true,
      },
    }),
    getGlobalAnalyticsActivity(ownerId, 12),
  ]);

  const latestCompletedReviewIds = latestCompletedReviews.map((r) => r.id);
  const currentReviewStatusGroups =
    latestCompletedReviewIds.length > 0
      ? await prisma.reviewFinding.groupBy({
          by: ["status"],
          where: { reviewId: { in: latestCompletedReviewIds } },
          _count: { _all: true },
        })
      : [];

  let secTotal = 0;
  let secOpen = 0;
  let secResolved = 0;
  for (const row of securityStatusGroups) {
    secTotal += row._count._all;
    if (row.status === "OPEN" || row.status === "CONFIRMED") {
      secOpen += row._count._all;
    } else if (row.status === "FIXED" || row.status === "IGNORED") {
      secResolved += row._count._all;
    }
  }

  let reviewSessionsTotal = 0;
  let reviewSessionsCompleted = 0;
  for (const row of reviewStatusGroups) {
    reviewSessionsTotal += row._count._all;
    if (row.status === "COMPLETED") {
      reviewSessionsCompleted += row._count._all;
    }
  }

  let uniqueCurrentTotal = 0;
  let uniqueCurrentOpen = 0;
  for (const row of currentReviewStatusGroups) {
    uniqueCurrentTotal += row._count._all;
    if (row.status === "OPEN") {
      uniqueCurrentOpen += row._count._all;
    }
  }

  const analyzedRepositories = repos.filter(
    (r) =>
      r.status === "COMPLETED" &&
      (r.codeIntelligenceStatus === "COMPLETED" ||
        r.codeIntelligenceStatus === "PARTIAL" ||
        r.securityScanStatus === "COMPLETED" ||
        r.securityScanStatus === "PARTIAL" ||
        r.ragIndexStatus === "COMPLETED" ||
        r.ragIndexStatus === "PARTIAL"),
  ).length;

  const totalSourceFiles = repos.reduce((sum, r) => sum + r.eligibleFiles, 0);

  const distribution: Record<HealthBand, number> = {
    HEALTHY: 0,
    MODERATE: 0,
    ATTENTION: 0,
    INSUFFICIENT_DATA: 0,
  };
  let scoredSum = 0;
  let scoredCount = 0;
  for (const hs of healthScores) {
    distribution[hs.band] += 1;
    if (hs.status === "SCORED" && hs.score !== null) {
      scoredSum += hs.score;
      scoredCount += 1;
    }
  }

  const repositoriesRequiringAttention = healthScores
    .filter(
      (h) =>
        h.band === "ATTENTION" ||
        h.band === "MODERATE" ||
        h.counts.criticalHighSecurityFindings > 0,
    )
    .sort((a, b) => (a.score ?? 999) - (b.score ?? 999))
    .slice(0, 6);

  return {
    kpis: {
      totalRepositories: repos.length,
      analyzedRepositories,
      totalSourceFiles,
      totalIndexedChunks: chunkAgg._sum.indexedChunkCount ?? 0,
      securityFindingsTotal: secTotal,
      securityFindingsOpen: secOpen,
      securityFindingsResolved: secResolved,
      securityCriticalHighOpen: criticalHighOpenCount,
      codeReviewSessionsTotal: reviewSessionsTotal,
      codeReviewSessionsCompleted: reviewSessionsCompleted,
      reviewFindingsHistoricalTotal,
      reviewFindingsUniqueCurrentTotal: uniqueCurrentTotal,
      reviewFindingsUniqueCurrentOpen: uniqueCurrentOpen,
    },
    healthSummary: {
      scoredRepositoryCount: scoredCount,
      insufficientDataCount: distribution.INSUFFICIENT_DATA,
      averageScore: scoredCount > 0 ? Math.round(scoredSum / scoredCount) : null,
      distribution,
    },
    repositoriesRequiringAttention,
    recentSecurityFindings: recentSecurityRows.map((item) => ({
      id: item.id,
      repositoryId: item.repositoryId,
      repositoryName: repoNameMap.get(item.repositoryId) ?? "Unknown",
      title: item.title,
      severity: item.severity,
      category: item.category,
      status: item.status,
      relativePath: item.relativePath,
      startLine: item.startLine,
      createdAt: item.createdAt.toISOString(),
    })),
    recentCodeReviews: recentReviewRows.map((item) => ({
      id: item.id,
      repositoryId: item.repositoryId,
      repositoryName: repoNameMap.get(item.repositoryId) ?? "Unknown",
      scope: item.scope,
      status: item.status,
      findingsCount: item.findingsCount,
      recommendationsCount: item.recommendationsCount,
      createdAt: item.createdAt.toISOString(),
      completedAt: item.completedAt ? item.completedAt.toISOString() : null,
    })),
    recentActivity,
    latestPipelineStatuses: repos.slice(0, 12).map((r) => ({
      repositoryId: r.id,
      repositoryName: r.name,
      ingestionStatus: r.status,
      codeIntelligenceStatus: r.codeIntelligenceStatus,
      securityScanStatus: r.securityScanStatus,
      ragIndexStatus: r.ragIndexStatus,
      updatedAt: r.updatedAt.toISOString(),
    })),
  };
}

export async function getOwnedRepositoryAnalytics(
  ownerId: string,
  repositoryId: string,
): Promise<RepositoryAnalyticsPayload> {
  const repo = await assertOwnedRepositoryRecord(ownerId, repositoryId);

  const [
    healthList,
    analyzableFilesCount,
    languageGroups,
    extensionGroups,
    embeddingIndex,
    latestCiRun,
    symbolKindGroups,
    exportedSymbolsCount,
    depStatusGroups,
    depOutGroups,
    depInGroups,
    qualityAgg,
    qualityBucketsRows,
    qualityHotspots,
    secSeverityGroups,
    secCategoryGroups,
    secStatusGroups,
    latestCompletedScan,
    reviewTotalCount,
    reviewCompletedCount,
    latestCompletedReview,
    recCount,
    patchCount,
  ] = await Promise.all([
    computeOwnedRepositoriesHealth(ownerId, repositoryId),
    prisma.repositoryFile.count({ where: { repositoryId, isAnalyzable: true } }),
    prisma.repositoryFile.groupBy({
      by: ["language"],
      where: { repositoryId },
      _count: { _all: true },
      _sum: { sizeBytes: true },
      orderBy: { _count: { language: "desc" } },
      take: 20,
    }),
    prisma.repositoryFile.groupBy({
      by: ["extension"],
      where: { repositoryId },
      _count: { _all: true },
      orderBy: { _count: { extension: "desc" } },
      take: 15,
    }),
    prisma.embeddingIndex.findUnique({
      where: { repositoryId },
      select: {
        indexedChunkCount: true,
        failedChunkCount: true,
        modelName: true,
        lastIndexedAt: true,
      },
    }),
    prisma.codeIntelligenceRun.findFirst({
      where: { repositoryId, status: { in: ["COMPLETED", "PARTIAL"] } },
      orderBy: { createdAt: "desc" },
      select: { cycleCount: true, completedAt: true, createdAt: true },
    }),
    prisma.codeSymbol.groupBy({
      by: ["kind"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.codeSymbol.count({ where: { repositoryId, exported: true } }),
    prisma.codeDependency.groupBy({
      by: ["resolutionStatus"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.codeDependency.groupBy({
      by: ["sourceFileId"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.codeDependency.groupBy({
      by: ["targetFileId"],
      where: { repositoryId, targetFileId: { not: null } },
      _count: { _all: true },
    }),
    prisma.fileQualityMetric.aggregate({
      where: { repositoryId },
      _count: { _all: true },
      _sum: { lineCount: true, functionCount: true, duplicateBlockCount: true },
      _avg: { maintainabilityIndex: true, avgCyclomaticComplexity: true },
      _max: { maxCyclomaticComplexity: true },
    }),
    prisma.fileQualityMetric.findMany({
      where: { repositoryId },
      select: { maxCyclomaticComplexity: true },
    }),
    prisma.fileQualityMetric.findMany({
      where: { repositoryId },
      orderBy: [{ maxCyclomaticComplexity: "desc" }, { duplicateBlockCount: "desc" }],
      take: 10,
      select: {
        fileId: true,
        relativePath: true,
        language: true,
        lineCount: true,
        functionCount: true,
        maxCyclomaticComplexity: true,
        maxNestingDepth: true,
        maintainabilityIndex: true,
        duplicateBlockCount: true,
      },
    }),
    prisma.scanFinding.groupBy({
      by: ["severity"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["category"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["status"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.repositoryScan.findFirst({
      where: { repositoryId, status: { in: ["COMPLETED", "PARTIAL"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
    prisma.codeReview.count({ where: { repositoryId, ownerId } }),
    prisma.codeReview.count({ where: { repositoryId, ownerId, status: "COMPLETED" } }),
    prisma.codeReview.findFirst({
      where: { repositoryId, ownerId, status: "COMPLETED" },
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
      select: { id: true },
    }),
    prisma.refactoringRecommendation.count({ where: { repositoryId } }),
    prisma.proposedPatch.count({ where: { repositoryId } }),
  ]);

  // Top connected files via batch degree map
  const degreeMap = new Map<string, { inCount: number; outCount: number }>();
  for (const row of depOutGroups) {
    const e = degreeMap.get(row.sourceFileId) ?? { inCount: 0, outCount: 0 };
    e.outCount = row._count._all;
    degreeMap.set(row.sourceFileId, e);
  }
  for (const row of depInGroups) {
    if (!row.targetFileId) continue;
    const e = degreeMap.get(row.targetFileId) ?? { inCount: 0, outCount: 0 };
    e.inCount = row._count._all;
    degreeMap.set(row.targetFileId, e);
  }
  const topFileIds = Array.from(degreeMap.entries())
    .sort((a, b) => b[1].inCount + b[1].outCount - (a[1].inCount + a[1].outCount))
    .slice(0, 8)
    .map(([fileId]) => fileId);
  const topFilesRows =
    topFileIds.length > 0
      ? await prisma.repositoryFile.findMany({
          where: { id: { in: topFileIds } },
          select: { id: true, relativePath: true, language: true },
        })
      : [];
  const topFileInfo = new Map(topFilesRows.map((f) => [f.id, f]));
  const mostConnectedFiles = topFileIds
    .map((fileId) => {
      const info = topFileInfo.get(fileId);
      const deg = degreeMap.get(fileId);
      if (!info || !deg) return null;
      return {
        fileId,
        relativePath: info.relativePath,
        language: info.language,
        incomingCount: deg.inCount,
        outgoingCount: deg.outCount,
        totalDegree: deg.inCount + deg.outCount,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  // Symbol counts
  let totalSymbols = 0;
  const symbolsByKind = symbolKindGroups
    .map((g) => {
      totalSymbols += g._count._all;
      return { kind: g.kind, count: g._count._all };
    })
    .sort((a, b) => b.count - a.count);

  // Dependency counts
  let totalDependencies = 0;
  let internalDependencies = 0;
  let externalDependencies = 0;
  let unresolvedDependencies = 0;
  for (const g of depStatusGroups) {
    totalDependencies += g._count._all;
    if (g.resolutionStatus === "INTERNAL_RESOLVED") internalDependencies += g._count._all;
    else if (g.resolutionStatus === "EXTERNAL_PACKAGE") externalDependencies += g._count._all;
    else if (g.resolutionStatus === "UNRESOLVED") unresolvedDependencies += g._count._all;
  }

  // Quality complexity buckets
  const bucketCounts = {
    "1-5 (Low)": 0,
    "6-10 (Moderate)": 0,
    "11-15 (Elevated)": 0,
    "16+ (High)": 0,
  };
  for (const row of qualityBucketsRows) {
    const c = row.maxCyclomaticComplexity;
    if (c <= 5) bucketCounts["1-5 (Low)"] += 1;
    else if (c <= 10) bucketCounts["6-10 (Moderate)"] += 1;
    else if (c <= 15) bucketCounts["11-15 (Elevated)"] += 1;
    else bucketCounts["16+ (High)"] += 1;
  }

  // Security & Review summaries
  const bySeverity: Record<FindingSeverity, number> = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    INFO: 0,
  };
  let totalUniqueFindings = 0;
  for (const g of secSeverityGroups) {
    bySeverity[g.severity] = g._count._all;
    totalUniqueFindings += g._count._all;
  }
  const byCategory: Record<FindingCategory, number> = {
    SECURITY: 0,
    SECRET: 0,
    DEPENDENCY_VULNERABILITY: 0,
    CODE_QUALITY: 0,
  };
  for (const g of secCategoryGroups) {
    byCategory[g.category] = g._count._all;
  }
  let openFindings = 0;
  let resolvedFindings = 0;
  for (const g of secStatusGroups) {
    if (g.status === "OPEN" || g.status === "CONFIRMED") openFindings += g._count._all;
    else resolvedFindings += g._count._all;
  }

  const latestReviewFindings = latestCompletedReview
    ? await prisma.reviewFinding.groupBy({
        by: ["status"],
        where: { reviewId: latestCompletedReview.id },
        _count: { _all: true },
      })
    : [];
  let latestReviewFindingsTotal = 0;
  let latestReviewFindingsOpen = 0;
  for (const g of latestReviewFindings) {
    latestReviewFindingsTotal += g._count._all;
    if (g.status === "OPEN") latestReviewFindingsOpen += g._count._all;
  }

  const unavailableMetricsNotice: string[] = [
    "Automated unit-test pass rates, line/branch test coverage, and runtime latency benchmarks are not measured because RepoSentinel never executes imported repository code.",
  ];
  if (!latestCiRun)
    unavailableMetricsNotice.push(
      "AST & dependency graph metrics are unavailable until Code Intelligence completes.",
    );
  if (!latestCompletedScan)
    unavailableMetricsNotice.push(
      "Static security & quality metrics are unavailable until Security Analysis completes.",
    );
  if (!embeddingIndex)
    unavailableMetricsNotice.push(
      "RAG vector chunk metrics are unavailable until RAG indexing runs.",
    );
  if (!latestCompletedReview)
    unavailableMetricsNotice.push(
      "AI code review metrics are unavailable until a Code Review completes.",
    );

  return {
    repository: {
      id: repo.id,
      name: repo.name,
      fullName: repo.fullName,
      status: repo.status,
      codeIntelligenceStatus: repo.codeIntelligenceStatus,
      securityScanStatus: repo.securityScanStatus,
      ragIndexStatus: repo.ragIndexStatus,
      createdAt: repo.createdAt.toISOString(),
      updatedAt: repo.updatedAt.toISOString(),
    },
    composition: {
      totalFiles: repo.totalFiles,
      eligibleFiles: repo.eligibleFiles,
      analyzableFilesCount,
      totalSourceSizeBytes: repo.totalSourceSizeBytes,
      languageDistribution: languageGroups.map((g) => ({
        language: g.language,
        fileCount: g._count._all,
        sizeBytes: g._sum.sizeBytes ?? 0,
      })),
      extensionDistribution: extensionGroups.map((g) => ({
        extension: g.extension || "(none)",
        fileCount: g._count._all,
      })),
      indexedChunkCount: embeddingIndex?.indexedChunkCount ?? 0,
      failedChunkCount: embeddingIndex?.failedChunkCount ?? 0,
      embeddingModel: embeddingIndex?.modelName ?? null,
      lastIndexedAt: embeddingIndex?.lastIndexedAt
        ? embeddingIndex.lastIndexedAt.toISOString()
        : null,
    },
    codeIntelligence: {
      hasAnalysis: Boolean(latestCiRun),
      lastAnalyzedAt: latestCiRun
        ? (latestCiRun.completedAt ?? latestCiRun.createdAt).toISOString()
        : null,
      totalSymbols,
      exportedSymbolsCount,
      symbolsByKind,
      totalDependencies,
      internalDependencies,
      externalDependencies,
      unresolvedDependencies,
      cycleCount: latestCiRun?.cycleCount ?? 0,
      mostConnectedFiles,
    },
    codeQuality: {
      hasQualityMetrics: qualityAgg._count._all > 0,
      measuredFileCount: qualityAgg._count._all,
      totalLineCount: qualityAgg._sum.lineCount ?? 0,
      totalFunctions: qualityAgg._sum.functionCount ?? 0,
      avgMaintainabilityIndex:
        qualityAgg._avg.maintainabilityIndex !== null
          ? Number(qualityAgg._avg.maintainabilityIndex.toFixed(1))
          : null,
      avgCyclomaticComplexity:
        qualityAgg._avg.avgCyclomaticComplexity !== null
          ? Number(qualityAgg._avg.avgCyclomaticComplexity.toFixed(2))
          : null,
      maxCyclomaticComplexity: qualityAgg._max.maxCyclomaticComplexity ?? null,
      totalDuplicateBlocks: qualityAgg._sum.duplicateBlockCount ?? 0,
      complexityDistribution: Object.entries(bucketCounts).map(([bucket, count]) => ({
        bucket,
        count,
      })),
      complexityHotspots: qualityHotspots,
    },
    securitySummary: {
      hasScan: Boolean(latestCompletedScan),
      totalUniqueFindings,
      openFindings,
      resolvedFindings,
      bySeverity,
      byCategory,
    },
    reviewSummary: {
      totalSessions: reviewTotalCount,
      completedSessions: reviewCompletedCount,
      latestReviewFindingsOpen,
      latestReviewFindingsTotal,
      totalRecommendations: recCount,
      totalPatches: patchCount,
    },
    health: healthList[0]!,
    unavailableMetricsNotice,
  };
}

export async function getOwnedRepositoryAnalyticsHistory(
  ownerId: string,
  repositoryId: string,
): Promise<RepositoryAnalyticsHistoryPayload> {
  await assertOwnedRepositoryRecord(ownerId, repositoryId);

  const [ciRuns, secScans, idxRuns, codeReviews] = await Promise.all([
    prisma.codeIntelligenceRun.findMany({
      where: { repositoryId },
      orderBy: { createdAt: "asc" },
      take: 30,
      select: {
        id: true,
        status: true,
        filesParsed: true,
        symbolCount: true,
        dependencyCount: true,
        cycleCount: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.repositoryScan.findMany({
      where: { repositoryId },
      orderBy: { createdAt: "asc" },
      take: 30,
      select: {
        id: true,
        status: true,
        totalFindings: true,
        criticalCount: true,
        highCount: true,
        mediumCount: true,
        lowCount: true,
        infoCount: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.indexingRun.findMany({
      where: { repositoryId },
      orderBy: { createdAt: "asc" },
      take: 30,
      select: {
        id: true,
        status: true,
        totalChunks: true,
        embeddedChunks: true,
        skippedUnchangedChunks: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prisma.codeReview.findMany({
      where: { repositoryId, ownerId },
      orderBy: { createdAt: "asc" },
      take: 30,
      select: {
        id: true,
        scope: true,
        status: true,
        filesReviewed: true,
        findingsCount: true,
        recommendationsCount: true,
        completedAt: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    repositoryId,
    limitationNotice:
      "Timestamps represent persisted execution runs (completedAt with createdAt fallback). Current finding triage statuses (e.g., FIXED/OPEN) are stored on the latest deduplicated finding rows rather than per-historical-run status snapshots.",
    codeIntelligenceRuns: ciRuns.map((r) => ({
      id: r.id,
      status: r.status,
      filesParsed: r.filesParsed,
      symbolCount: r.symbolCount,
      dependencyCount: r.dependencyCount,
      cycleCount: r.cycleCount,
      timestamp: (r.completedAt ?? r.createdAt).toISOString(),
    })),
    securityScans: secScans.map((s) => ({
      id: s.id,
      status: s.status,
      totalFindings: s.totalFindings,
      criticalCount: s.criticalCount,
      highCount: s.highCount,
      mediumCount: s.mediumCount,
      lowCount: s.lowCount,
      infoCount: s.infoCount,
      timestamp: (s.completedAt ?? s.createdAt).toISOString(),
    })),
    indexingRuns: idxRuns.map((r) => ({
      id: r.id,
      status: r.status,
      totalChunks: r.totalChunks,
      embeddedChunks: r.embeddedChunks,
      skippedUnchangedChunks: r.skippedUnchangedChunks,
      timestamp: (r.completedAt ?? r.createdAt).toISOString(),
    })),
    codeReviews: codeReviews.map((c) => ({
      id: c.id,
      scope: c.scope,
      status: c.status,
      filesReviewed: c.filesReviewed,
      findingsCount: c.findingsCount,
      recommendationsCount: c.recommendationsCount,
      timestamp: (c.completedAt ?? c.createdAt).toISOString(),
    })),
  };
}

export async function getSecurityAnalyticsSummary(
  ownerId: string,
  filter: AnalyticsFilterQuery,
): Promise<SecurityAnalyticsSummaryPayload> {
  const repos = await getOwnedRepositoriesBasic(ownerId, filter.repositoryId);
  const repoIds = repos.map((r) => r.id);
  const repoNameMap = new Map(repos.map((r) => [r.id, r.name]));
  const dateFilter = buildDateFilter(filter.from, filter.to);

  if (repoIds.length === 0) {
    return {
      dateRange: { from: filter.from ?? null, to: filter.to ?? null },
      kpis: {
        totalFindings: 0,
        criticalFindings: 0,
        highFindings: 0,
        mediumFindings: 0,
        lowFindings: 0,
        infoFindings: 0,
        openFindings: 0,
        confirmedFindings: 0,
        resolvedFindings: 0,
        dependencyVulnerabilities: 0,
        secretFindings: 0,
        securityCodeFindings: 0,
        qualityFindings: 0,
      },
      bySeverity: ALL_SEVERITIES.map((severity) => ({ severity, count: 0 })),
      byCategory: ALL_FINDING_CATEGORIES.map((category) => ({ category, count: 0 })),
      byStatus: ALL_FINDING_STATUSES.map((status) => ({ status, count: 0 })),
      byTool: ALL_FINDING_TOOLS.map((tool) => ({ tool, count: 0 })),
      repositoryComparison: [],
      dependencyVulnerabilityDistribution: ALL_SEVERITIES.map((severity) => ({
        severity,
        count: 0,
      })),
    };
  }

  const baseWhere: Prisma.ScanFindingWhereInput = {
    repositoryId: { in: repoIds },
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const [
    sevGroups,
    catGroups,
    statGroups,
    toolGroups,
    repoStatGroups,
    repoCritHighGroups,
    depVulnGroups,
  ] = await Promise.all([
    prisma.scanFinding.groupBy({ by: ["severity"], where: baseWhere, _count: { _all: true } }),
    prisma.scanFinding.groupBy({ by: ["category"], where: baseWhere, _count: { _all: true } }),
    prisma.scanFinding.groupBy({ by: ["status"], where: baseWhere, _count: { _all: true } }),
    prisma.scanFinding.groupBy({ by: ["tool"], where: baseWhere, _count: { _all: true } }),
    prisma.scanFinding.groupBy({
      by: ["repositoryId", "status"],
      where: baseWhere,
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["repositoryId"],
      where: { ...baseWhere, severity: { in: ["CRITICAL", "HIGH"] } },
      _count: { _all: true },
    }),
    prisma.scanFinding.groupBy({
      by: ["severity"],
      where: { ...baseWhere, category: "DEPENDENCY_VULNERABILITY" },
      _count: { _all: true },
    }),
  ]);

  const sevMap = new Map(sevGroups.map((g) => [g.severity, g._count._all]));
  const catMap = new Map(catGroups.map((g) => [g.category, g._count._all]));
  const statMap = new Map(statGroups.map((g) => [g.status, g._count._all]));
  const toolMap = new Map(toolGroups.map((g) => [g.tool, g._count._all]));
  const depMap = new Map(depVulnGroups.map((g) => [g.severity, g._count._all]));

  const totalFindings = sevGroups.reduce((s, g) => s + g._count._all, 0);

  const repoCompMap = new Map<string, { total: number; open: number; critHigh: number }>();
  for (const r of repos) {
    repoCompMap.set(r.id, { total: 0, open: 0, critHigh: 0 });
  }
  for (const g of repoStatGroups) {
    const entry = repoCompMap.get(g.repositoryId);
    if (!entry) continue;
    entry.total += g._count._all;
    if (g.status === "OPEN" || g.status === "CONFIRMED") entry.open += g._count._all;
  }
  for (const g of repoCritHighGroups) {
    const entry = repoCompMap.get(g.repositoryId);
    if (entry) entry.critHigh = g._count._all;
  }

  const repositoryComparison = Array.from(repoCompMap.entries())
    .map(([repositoryId, stats]) => ({
      repositoryId,
      repositoryName: repoNameMap.get(repositoryId) ?? "Unknown",
      totalFindings: stats.total,
      openFindings: stats.open,
      criticalHighCount: stats.critHigh,
    }))
    .sort((a, b) => b.totalFindings - a.totalFindings)
    .slice(0, 12);

  return {
    dateRange: { from: filter.from ?? null, to: filter.to ?? null },
    kpis: {
      totalFindings,
      criticalFindings: sevMap.get("CRITICAL") ?? 0,
      highFindings: sevMap.get("HIGH") ?? 0,
      mediumFindings: sevMap.get("MEDIUM") ?? 0,
      lowFindings: sevMap.get("LOW") ?? 0,
      infoFindings: sevMap.get("INFO") ?? 0,
      openFindings: statMap.get("OPEN") ?? 0,
      confirmedFindings: statMap.get("CONFIRMED") ?? 0,
      resolvedFindings: (statMap.get("FIXED") ?? 0) + (statMap.get("IGNORED") ?? 0),
      dependencyVulnerabilities: catMap.get("DEPENDENCY_VULNERABILITY") ?? 0,
      secretFindings: catMap.get("SECRET") ?? 0,
      securityCodeFindings: catMap.get("SECURITY") ?? 0,
      qualityFindings: catMap.get("CODE_QUALITY") ?? 0,
    },
    bySeverity: ALL_SEVERITIES.map((severity) => ({ severity, count: sevMap.get(severity) ?? 0 })),
    byCategory: ALL_FINDING_CATEGORIES.map((category) => ({
      category,
      count: catMap.get(category) ?? 0,
    })),
    byStatus: ALL_FINDING_STATUSES.map((status) => ({ status, count: statMap.get(status) ?? 0 })),
    byTool: ALL_FINDING_TOOLS.map((tool) => ({ tool, count: toolMap.get(tool) ?? 0 })),
    repositoryComparison,
    dependencyVulnerabilityDistribution: ALL_SEVERITIES.map((severity) => ({
      severity,
      count: depMap.get(severity) ?? 0,
    })),
  };
}

export async function getSecurityAnalyticsTrends(
  ownerId: string,
  filter: AnalyticsFilterQuery,
): Promise<SecurityAnalyticsTrendsPayload> {
  const repos = await getOwnedRepositoriesBasic(ownerId, filter.repositoryId);
  const repoIds = repos.map((r) => r.id);

  const toDate = filter.to ? new Date(filter.to) : new Date();
  const fromDate = filter.from
    ? new Date(filter.from)
    : new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  const limitationNotice =
    "Time buckets aggregate real persisted ScanFinding.createdAt (first detected timestamp) and completed RepositoryScan totals only; no synthetic historical points are interpolated.";

  if (repoIds.length === 0) {
    return {
      interval: filter.interval,
      dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
      limitationNotice,
      buckets: [],
    };
  }

  const [findings, scans] = await Promise.all([
    prisma.scanFinding.findMany({
      where: {
        repositoryId: { in: repoIds },
        createdAt: { gte: fromDate, lte: toDate },
      },
      select: { severity: true, createdAt: true },
    }),
    prisma.repositoryScan.findMany({
      where: {
        repositoryId: { in: repoIds },
        status: { in: ["COMPLETED", "PARTIAL"] },
        createdAt: { gte: fromDate, lte: toDate },
      },
      select: { totalFindings: true, completedAt: true, createdAt: true },
    }),
  ]);

  const bucketMap = new Map<
    string,
    {
      periodStart: string;
      detectedCount: number;
      criticalHighDetected: number;
      scanRunsCount: number;
      scanReportedTotal: number;
    }
  >();

  for (const f of findings) {
    const key = formatPeriodBucket(f.createdAt, filter.interval);
    const entry = bucketMap.get(key) ?? {
      periodStart: key,
      detectedCount: 0,
      criticalHighDetected: 0,
      scanRunsCount: 0,
      scanReportedTotal: 0,
    };
    entry.detectedCount += 1;
    if (f.severity === "CRITICAL" || f.severity === "HIGH") {
      entry.criticalHighDetected += 1;
    }
    bucketMap.set(key, entry);
  }

  for (const s of scans) {
    const key = formatPeriodBucket(s.completedAt ?? s.createdAt, filter.interval);
    const entry = bucketMap.get(key) ?? {
      periodStart: key,
      detectedCount: 0,
      criticalHighDetected: 0,
      scanRunsCount: 0,
      scanReportedTotal: 0,
    };
    entry.scanRunsCount += 1;
    entry.scanReportedTotal += s.totalFindings;
    bucketMap.set(key, entry);
  }

  const buckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.periodStart.localeCompare(b.periodStart),
  );

  return {
    interval: filter.interval,
    dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
    limitationNotice,
    buckets,
  };
}

export async function listSecurityAnalyticsFindings(
  ownerId: string,
  query: SecurityAnalyticsFindingsQuery,
) {
  const repos = await getOwnedRepositoriesBasic(ownerId, query.repositoryId);
  const repoIds = repos.map((r) => r.id);
  const repoMap = new Map(repos.map((r) => [r.id, r]));
  const dateFilter = buildDateFilter(query.from, query.to);

  if (repoIds.length === 0) {
    return {
      items: [],
      pagination: buildPaginationMeta(query.page, query.limit, 0),
    };
  }

  const where: Prisma.ScanFindingWhereInput = {
    repositoryId: { in: repoIds },
    ...(dateFilter ? { createdAt: dateFilter } : {}),
    ...(query.severity ? { severity: query.severity } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { relativePath: { contains: query.search, mode: "insensitive" } },
            { ruleId: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [totalItems, rows] = await prisma.$transaction([
    prisma.scanFinding.count({ where }),
    prisma.scanFinding.findMany({
      where,
      orderBy: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }],
      skip,
      take: query.limit,
      select: {
        id: true,
        repositoryId: true,
        category: true,
        severity: true,
        status: true,
        tool: true,
        ruleId: true,
        title: true,
        relativePath: true,
        startLine: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
  ]);

  return {
    items: rows.map((row) => {
      const repo = repoMap.get(row.repositoryId);
      return {
        id: row.id,
        repositoryId: row.repositoryId,
        repositoryName: repo?.name ?? "Unknown",
        repositoryFullName: repo?.fullName ?? "Unknown",
        category: row.category,
        severity: row.severity,
        status: row.status,
        tool: row.tool,
        ruleId: row.ruleId,
        title: row.title,
        relativePath: row.relativePath,
        startLine: row.startLine,
        firstDetectedAt: row.createdAt.toISOString(),
        lastUpdatedAt: row.updatedAt.toISOString(),
      };
    }),
    pagination: buildPaginationMeta(query.page, query.limit, totalItems),
  };
}

export async function getCodeReviewAnalyticsSummary(
  ownerId: string,
  filter: AnalyticsFilterQuery,
): Promise<CodeReviewAnalyticsSummaryPayload> {
  const repos = await getOwnedRepositoriesBasic(ownerId, filter.repositoryId);
  const repoIds = repos.map((r) => r.id);
  const repoNameMap = new Map(repos.map((r) => [r.id, r.name]));
  const dateFilter = buildDateFilter(filter.from, filter.to);

  if (repoIds.length === 0) {
    return {
      dateRange: { from: filter.from ?? null, to: filter.to ?? null },
      sessions: { total: 0, completed: 0, failed: 0, cancelled: 0, active: 0 },
      historicalFindingsCount: 0,
      uniqueCurrentFindings: {
        total: 0,
        open: 0,
        accepted: 0,
        dismissed: 0,
        resolved: 0,
        bySeverity: ALL_SEVERITIES.map((severity) => ({ severity, count: 0 })),
        byCategory: ALL_REVIEW_CATEGORIES.map((category) => ({ category, count: 0 })),
        byStatus: ALL_REVIEW_STATUSES.map((status) => ({ status, count: 0 })),
      },
      recommendations: {
        total: 0,
        byComplexity: ALL_RISK_LEVELS.map((level) => ({ level, count: 0 })),
        byRisk: ALL_RISK_LEVELS.map((level) => ({ level, count: 0 })),
      },
      patches: {
        total: 0,
        appliedCount: 0,
        byValidationStatus: ALL_PATCH_STATUSES.map((status) => ({ status, count: 0 })),
      },
      repositoryComparison: [],
      recentReviews: [],
    };
  }

  const reviewWhere: Prisma.CodeReviewWhereInput = {
    repositoryId: { in: repoIds },
    ownerId,
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const findingWhereByDate: Prisma.ReviewFindingWhereInput = {
    repositoryId: { in: repoIds },
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const recWhere: Prisma.RefactoringRecommendationWhereInput = {
    repositoryId: { in: repoIds },
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const patchWhere: Prisma.ProposedPatchWhereInput = {
    repositoryId: { in: repoIds },
    ...(dateFilter ? { createdAt: dateFilter } : {}),
  };

  const [
    sessionGroups,
    historicalFindingsCount,
    latestCompletedReviews,
    recComplexityGroups,
    recRiskGroups,
    patchStatusGroups,
    appliedPatchCount,
    repoReviewGroups,
    repoRecGroups,
    repoPatchGroups,
    recentReviews,
  ] = await Promise.all([
    prisma.codeReview.groupBy({ by: ["status"], where: reviewWhere, _count: { _all: true } }),
    prisma.reviewFinding.count({ where: findingWhereByDate }),
    prisma.codeReview.findMany({
      where: { ...reviewWhere, status: "COMPLETED" },
      distinct: ["repositoryId"],
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
      select: { id: true, repositoryId: true },
    }),
    prisma.refactoringRecommendation.groupBy({
      by: ["estimatedComplexity"],
      where: recWhere,
      _count: { _all: true },
    }),
    prisma.refactoringRecommendation.groupBy({
      by: ["riskLevel"],
      where: recWhere,
      _count: { _all: true },
    }),
    prisma.proposedPatch.groupBy({
      by: ["validationStatus"],
      where: patchWhere,
      _count: { _all: true },
    }),
    prisma.proposedPatch.count({ where: { ...patchWhere, applied: true } }),
    prisma.codeReview.groupBy({
      by: ["repositoryId"],
      where: reviewWhere,
      _count: { _all: true },
    }),
    prisma.refactoringRecommendation.groupBy({
      by: ["repositoryId"],
      where: recWhere,
      _count: { _all: true },
    }),
    prisma.proposedPatch.groupBy({
      by: ["repositoryId"],
      where: patchWhere,
      _count: { _all: true },
    }),
    prisma.codeReview.findMany({
      where: reviewWhere,
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        repositoryId: true,
        scope: true,
        status: true,
        findingsCount: true,
        recommendationsCount: true,
        createdAt: true,
        completedAt: true,
      },
    }),
  ]);

  const latestReviewIds = latestCompletedReviews.map((r) => r.id);
  const [curSevGroups, curCatGroups, curStatGroups, curRepoOpenGroups] =
    latestReviewIds.length > 0
      ? await Promise.all([
          prisma.reviewFinding.groupBy({
            by: ["severity"],
            where: { reviewId: { in: latestReviewIds } },
            _count: { _all: true },
          }),
          prisma.reviewFinding.groupBy({
            by: ["category"],
            where: { reviewId: { in: latestReviewIds } },
            _count: { _all: true },
          }),
          prisma.reviewFinding.groupBy({
            by: ["status"],
            where: { reviewId: { in: latestReviewIds } },
            _count: { _all: true },
          }),
          prisma.reviewFinding.groupBy({
            by: ["repositoryId"],
            where: { reviewId: { in: latestReviewIds }, status: "OPEN" },
            _count: { _all: true },
          }),
        ])
      : [[], [], [], []];

  const sessMap = new Map(sessionGroups.map((g) => [g.status, g._count._all]));
  const totalSessions = sessionGroups.reduce((s, g) => s + g._count._all, 0);

  const curSevMap = new Map(curSevGroups.map((g) => [g.severity, g._count._all]));
  const curCatMap = new Map(curCatGroups.map((g) => [g.category, g._count._all]));
  const curStatMap = new Map(curStatGroups.map((g) => [g.status, g._count._all]));
  const curTotal = curStatGroups.reduce((s, g) => s + g._count._all, 0);

  const compMap = new Map(recComplexityGroups.map((g) => [g.estimatedComplexity, g._count._all]));
  const riskMap = new Map(recRiskGroups.map((g) => [g.riskLevel, g._count._all]));
  const totalRecs = recComplexityGroups.reduce((s, g) => s + g._count._all, 0);

  const patchMap = new Map(patchStatusGroups.map((g) => [g.validationStatus, g._count._all]));
  const totalPatches = patchStatusGroups.reduce((s, g) => s + g._count._all, 0);

  const revCountByRepo = new Map(repoReviewGroups.map((g) => [g.repositoryId, g._count._all]));
  const openCountByRepo = new Map(curRepoOpenGroups.map((g) => [g.repositoryId, g._count._all]));
  const recCountByRepo = new Map(repoRecGroups.map((g) => [g.repositoryId, g._count._all]));
  const patchCountByRepo = new Map(repoPatchGroups.map((g) => [g.repositoryId, g._count._all]));

  const repositoryComparison = repos
    .map((r) => ({
      repositoryId: r.id,
      repositoryName: r.name,
      sessionsCount: revCountByRepo.get(r.id) ?? 0,
      latestOpenFindings: openCountByRepo.get(r.id) ?? 0,
      recommendationsCount: recCountByRepo.get(r.id) ?? 0,
      patchesCount: patchCountByRepo.get(r.id) ?? 0,
    }))
    .filter((row) => row.sessionsCount > 0 || row.recommendationsCount > 0 || row.patchesCount > 0)
    .sort((a, b) => b.sessionsCount - a.sessionsCount)
    .slice(0, 12);

  return {
    dateRange: { from: filter.from ?? null, to: filter.to ?? null },
    sessions: {
      total: totalSessions,
      completed: sessMap.get("COMPLETED") ?? 0,
      failed: sessMap.get("FAILED") ?? 0,
      cancelled: sessMap.get("CANCELLED") ?? 0,
      active: (sessMap.get("QUEUED") ?? 0) + (sessMap.get("RUNNING") ?? 0),
    },
    historicalFindingsCount,
    uniqueCurrentFindings: {
      total: curTotal,
      open: curStatMap.get("OPEN") ?? 0,
      accepted: curStatMap.get("ACCEPTED") ?? 0,
      dismissed: curStatMap.get("DISMISSED") ?? 0,
      resolved: curStatMap.get("RESOLVED") ?? 0,
      bySeverity: ALL_SEVERITIES.map((severity) => ({
        severity,
        count: curSevMap.get(severity) ?? 0,
      })),
      byCategory: ALL_REVIEW_CATEGORIES.map((category) => ({
        category,
        count: curCatMap.get(category) ?? 0,
      })),
      byStatus: ALL_REVIEW_STATUSES.map((status) => ({
        status,
        count: curStatMap.get(status) ?? 0,
      })),
    },
    recommendations: {
      total: totalRecs,
      byComplexity: ALL_RISK_LEVELS.map((level) => ({ level, count: compMap.get(level) ?? 0 })),
      byRisk: ALL_RISK_LEVELS.map((level) => ({ level, count: riskMap.get(level) ?? 0 })),
    },
    patches: {
      total: totalPatches,
      appliedCount: appliedPatchCount,
      byValidationStatus: ALL_PATCH_STATUSES.map((status) => ({
        status,
        count: patchMap.get(status) ?? 0,
      })),
    },
    repositoryComparison,
    recentReviews: recentReviews.map((item) => ({
      id: item.id,
      repositoryId: item.repositoryId,
      repositoryName: repoNameMap.get(item.repositoryId) ?? "Unknown",
      scope: item.scope,
      status: item.status,
      findingsCount: item.findingsCount,
      recommendationsCount: item.recommendationsCount,
      createdAt: item.createdAt.toISOString(),
      completedAt: item.completedAt ? item.completedAt.toISOString() : null,
    })),
  };
}

export async function getCodeReviewAnalyticsTrends(
  ownerId: string,
  filter: AnalyticsFilterQuery,
): Promise<CodeReviewAnalyticsTrendsPayload> {
  const repos = await getOwnedRepositoriesBasic(ownerId, filter.repositoryId);
  const repoIds = repos.map((r) => r.id);

  const toDate = filter.to ? new Date(filter.to) : new Date();
  const fromDate = filter.from
    ? new Date(filter.from)
    : new Date(toDate.getTime() - 30 * 24 * 60 * 60 * 1000);

  const limitationNotice =
    "Trends reflect real CodeReview session creation timestamps and reported session finding/recommendation totals; no synthetic points are generated for inactive periods.";

  if (repoIds.length === 0) {
    return {
      interval: filter.interval,
      dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
      limitationNotice,
      buckets: [],
    };
  }

  const reviews = await prisma.codeReview.findMany({
    where: {
      repositoryId: { in: repoIds },
      ownerId,
      createdAt: { gte: fromDate, lte: toDate },
    },
    select: {
      status: true,
      findingsCount: true,
      recommendationsCount: true,
      createdAt: true,
    },
  });

  const bucketMap = new Map<
    string,
    {
      periodStart: string;
      sessionsStarted: number;
      completedSessions: number;
      findingsReported: number;
      recommendationsReported: number;
    }
  >();

  for (const r of reviews) {
    const key = formatPeriodBucket(r.createdAt, filter.interval);
    const entry = bucketMap.get(key) ?? {
      periodStart: key,
      sessionsStarted: 0,
      completedSessions: 0,
      findingsReported: 0,
      recommendationsReported: 0,
    };
    entry.sessionsStarted += 1;
    if (r.status === "COMPLETED") {
      entry.completedSessions += 1;
      entry.findingsReported += r.findingsCount;
      entry.recommendationsReported += r.recommendationsCount;
    }
    bucketMap.set(key, entry);
  }

  return {
    interval: filter.interval,
    dateRange: { from: fromDate.toISOString(), to: toDate.toISOString() },
    limitationNotice,
    buckets: Array.from(bucketMap.values()).sort((a, b) =>
      a.periodStart.localeCompare(b.periodStart),
    ),
  };
}
