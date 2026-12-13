import type { GenerateReportBody } from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import {
  HEALTH_SCORE_DISCLAIMER,
  HEALTH_SCORE_FORMULA_DESCRIPTION,
} from "../analytics/analytics.metrics.js";
import {
  assertOwnedRepositoryRecord,
  computeOwnedRepositoriesHealth,
  getOwnedRepositoriesBasic,
} from "../analytics/analytics.queries.js";
import {
  getCodeReviewAnalyticsSummary,
  getOwnedRepositoryAnalytics,
  getOwnedRepositoryAnalyticsHistory,
  getSecurityAnalyticsSummary,
} from "../analytics/analytics.service.js";
import { renderReportPdfBuffer, type PdfSectionBlock } from "./report-pdf.service.js";
import { buildCsvDocument, buildSafeReportFilename, MAX_EXPORT_ROWS } from "./report-sanitizer.js";

export interface GeneratedReportResult {
  buffer: Buffer;
  contentType: string;
  filename: string;
  rowCount?: number;
}

export async function generateOwnerReport(
  ownerId: string,
  input: GenerateReportBody,
): Promise<GeneratedReportResult> {
  const targetRepo = input.repositoryId
    ? await assertOwnedRepositoryRecord(ownerId, input.repositoryId)
    : null;
  const scopeSlug = targetRepo ? targetRepo.name : "workspace";
  const filename = buildSafeReportFilename(input.reportType, input.format, scopeSlug);
  const dateFilter =
    input.from || input.to
      ? {
          ...(input.from ? { gte: new Date(input.from) } : {}),
          ...(input.to ? { lte: new Date(input.to) } : {}),
        }
      : undefined;

  if (input.format === "CSV") {
    return generateCsvReport(ownerId, input, targetRepo?.id ?? undefined, filename, dateFilter);
  }

  return generatePdfReport(ownerId, input, targetRepo, filename, dateFilter);
}

async function generateCsvReport(
  ownerId: string,
  input: GenerateReportBody,
  repositoryId: string | undefined,
  filename: string,
  dateFilter: { gte?: Date; lte?: Date } | undefined,
): Promise<GeneratedReportResult> {
  const ownedRepos = await getOwnedRepositoriesBasic(ownerId, repositoryId);
  const repoIds = ownedRepos.map((r) => r.id);
  const repoMap = new Map(ownedRepos.map((r) => [r.id, r]));

  if (repoIds.length === 0) {
    return {
      buffer: Buffer.from(
        buildCsvDocument(["Notice"], [["No repositories matched export scope"]]),
        "utf8",
      ),
      contentType: "text/csv; charset=utf-8",
      filename,
      rowCount: 0,
    };
  }

  if (input.reportType === "SECURITY") {
    const findings = await prisma.scanFinding.findMany({
      where: {
        repositoryId: { in: repoIds },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: MAX_EXPORT_ROWS,
      select: {
        repositoryId: true,
        severity: true,
        category: true,
        status: true,
        tool: true,
        ruleId: true,
        relativePath: true,
        startLine: true,
        title: true,
        remediation: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    const csv = buildCsvDocument(
      [
        "Repository",
        "Severity",
        "Category",
        "Status",
        "Tool",
        "RuleId",
        "FilePath",
        "Line",
        "Title",
        "Remediation",
        "FirstDetectedAt",
        "LastUpdatedAt",
      ],
      findings.map((f) => [
        repoMap.get(f.repositoryId)?.fullName ?? f.repositoryId,
        f.severity,
        f.category,
        f.status,
        f.tool,
        f.ruleId,
        f.relativePath,
        f.startLine,
        f.title,
        f.remediation ?? "",
        f.createdAt.toISOString(),
        f.updatedAt.toISOString(),
      ]),
    );

    return {
      buffer: Buffer.from(csv, "utf8"),
      contentType: "text/csv; charset=utf-8",
      filename,
      rowCount: findings.length,
    };
  }

  if (input.reportType === "AI_CODE_REVIEW") {
    const findings = await prisma.reviewFinding.findMany({
      where: {
        repositoryId: { in: repoIds },
        review: { ownerId },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: MAX_EXPORT_ROWS,
      select: {
        repositoryId: true,
        reviewId: true,
        severity: true,
        category: true,
        status: true,
        confidence: true,
        title: true,
        whyItMatters: true,
        recommendedFix: true,
        relativePath: true,
        startLine: true,
        endLine: true,
        symbolName: true,
        createdAt: true,
      },
    });

    const csv = buildCsvDocument(
      [
        "Repository",
        "ReviewId",
        "Severity",
        "Category",
        "Status",
        "Confidence",
        "FilePath",
        "StartLine",
        "EndLine",
        "Symbol",
        "Title",
        "WhyItMatters",
        "RecommendedFix",
        "CreatedAt",
      ],
      findings.map((f) => [
        repoMap.get(f.repositoryId)?.fullName ?? f.repositoryId,
        f.reviewId,
        f.severity,
        f.category,
        f.status,
        f.confidence,
        f.relativePath,
        f.startLine,
        f.endLine,
        f.symbolName ?? "",
        f.title,
        f.whyItMatters,
        f.recommendedFix,
        f.createdAt.toISOString(),
      ]),
    );

    return {
      buffer: Buffer.from(csv, "utf8"),
      contentType: "text/csv; charset=utf-8",
      filename,
      rowCount: findings.length,
    };
  }

  if (input.reportType === "REFACTORING_RECOMMENDATIONS") {
    const recs = await prisma.refactoringRecommendation.findMany({
      where: {
        repositoryId: { in: repoIds },
        review: { ownerId },
        ...(dateFilter ? { createdAt: dateFilter } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: MAX_EXPORT_ROWS,
      select: {
        repositoryId: true,
        reviewId: true,
        title: true,
        estimatedComplexity: true,
        riskLevel: true,
        relativePath: true,
        startLine: true,
        endLine: true,
        problemDescription: true,
        expectedBenefit: true,
        proposedSolution: true,
        affectedFiles: true,
        createdAt: true,
      },
    });

    const csv = buildCsvDocument(
      [
        "Repository",
        "ReviewId",
        "Title",
        "EstimatedComplexity",
        "RiskLevel",
        "FilePath",
        "StartLine",
        "EndLine",
        "ProblemDescription",
        "ExpectedBenefit",
        "ProposedSolution",
        "AffectedFiles",
        "CreatedAt",
      ],
      recs.map((r) => [
        repoMap.get(r.repositoryId)?.fullName ?? r.repositoryId,
        r.reviewId,
        r.title,
        r.estimatedComplexity,
        r.riskLevel,
        r.relativePath,
        r.startLine,
        r.endLine,
        r.problemDescription,
        r.expectedBenefit,
        r.proposedSolution,
        Array.isArray(r.affectedFiles) ? r.affectedFiles.join("; ") : "",
        r.createdAt.toISOString(),
      ]),
    );

    return {
      buffer: Buffer.from(csv, "utf8"),
      contentType: "text/csv; charset=utf-8",
      filename,
      rowCount: recs.length,
    };
  }

  // REPOSITORY_HEALTH or COMBINED_INTELLIGENCE CSV -> Repository metrics matrix
  const healthList = await computeOwnedRepositoriesHealth(ownerId, repositoryId);
  const [symbolGroups, depGroups, chunkIndices, reviewGroups, recGroups] = await Promise.all([
    prisma.codeSymbol.groupBy({
      by: ["repositoryId"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
    }),
    prisma.codeDependency.groupBy({
      by: ["repositoryId"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
    }),
    prisma.embeddingIndex.findMany({
      where: { repositoryId: { in: repoIds } },
      select: { repositoryId: true, indexedChunkCount: true },
    }),
    prisma.codeReview.groupBy({
      by: ["repositoryId"],
      where: { repositoryId: { in: repoIds }, ownerId },
      _count: { _all: true },
    }),
    prisma.refactoringRecommendation.groupBy({
      by: ["repositoryId"],
      where: { repositoryId: { in: repoIds } },
      _count: { _all: true },
    }),
  ]);

  const symMap = new Map(symbolGroups.map((g) => [g.repositoryId, g._count._all]));
  const depMap = new Map(depGroups.map((g) => [g.repositoryId, g._count._all]));
  const chunkMap = new Map(chunkIndices.map((g) => [g.repositoryId, g.indexedChunkCount]));
  const revMap = new Map(reviewGroups.map((g) => [g.repositoryId, g._count._all]));
  const recMap = new Map(recGroups.map((g) => [g.repositoryId, g._count._all]));

  const csv = buildCsvDocument(
    [
      "Repository",
      "IngestionStatus",
      "HealthStatus",
      "HealthBand",
      "HealthScore",
      "CoveragePercent",
      "TotalFiles",
      "EligibleFiles",
      "IndexedChunks",
      "Symbols",
      "Dependencies",
      "Cycles",
      "HighComplexityFiles",
      "OpenSecurityFindings",
      "CriticalHighSecurityFindings",
      "CodeReviewSessions",
      "OpenLatestReviewFindings",
      "RefactoringRecommendations",
    ],
    healthList.map((h) => {
      const repo = repoMap.get(h.repositoryId);
      return [
        h.fullName,
        repo?.status ?? "",
        h.status,
        h.band,
        h.score ?? "Not enough data",
        h.analysisCoveragePercent,
        repo?.totalFiles ?? 0,
        repo?.eligibleFiles ?? 0,
        chunkMap.get(h.repositoryId) ?? 0,
        symMap.get(h.repositoryId) ?? 0,
        depMap.get(h.repositoryId) ?? 0,
        h.counts.dependencyCycles,
        h.counts.highComplexityFiles,
        h.counts.openSecurityFindings,
        h.counts.criticalHighSecurityFindings,
        revMap.get(h.repositoryId) ?? 0,
        h.counts.openReviewFindings,
        recMap.get(h.repositoryId) ?? 0,
      ];
    }),
  );

  return {
    buffer: Buffer.from(csv, "utf8"),
    contentType: "text/csv; charset=utf-8",
    filename,
    rowCount: healthList.length,
  };
}

async function generatePdfReport(
  ownerId: string,
  input: GenerateReportBody,
  targetRepo: Awaited<ReturnType<typeof assertOwnedRepositoryRecord>> | null,
  filename: string,
  dateFilter: { gte?: Date; lte?: Date } | undefined,
): Promise<GeneratedReportResult> {
  const generatedAtIso = new Date().toISOString();
  const dateRangeLabel =
    input.from || input.to
      ? `${input.from ?? "beginning"} to ${input.to ?? "present"}`
      : "All recorded history";

  if (
    targetRepo &&
    (input.reportType === "COMBINED_INTELLIGENCE" || input.reportType === "REPOSITORY_HEALTH")
  ) {
    const [analytics, history, topSecFindings, topRevFindings, topRecs] = await Promise.all([
      getOwnedRepositoryAnalytics(ownerId, targetRepo.id),
      getOwnedRepositoryAnalyticsHistory(ownerId, targetRepo.id),
      prisma.scanFinding.findMany({
        where: { repositoryId: targetRepo.id, ...(dateFilter ? { createdAt: dateFilter } : {}) },
        orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
        take: 15,
        select: {
          severity: true,
          category: true,
          status: true,
          ruleId: true,
          relativePath: true,
          startLine: true,
          title: true,
        },
      }),
      prisma.reviewFinding.findMany({
        where: {
          repositoryId: targetRepo.id,
          review: { ownerId },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
        take: 12,
        select: {
          severity: true,
          category: true,
          status: true,
          relativePath: true,
          startLine: true,
          title: true,
          whyItMatters: true,
        },
      }),
      prisma.refactoringRecommendation.findMany({
        where: {
          repositoryId: targetRepo.id,
          review: { ownerId },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          title: true,
          estimatedComplexity: true,
          riskLevel: true,
          relativePath: true,
          startLine: true,
          expectedBenefit: true,
        },
      }),
    ]);

    const healthDisplay =
      analytics.health.score !== null
        ? `${analytics.health.score}/100 (${analytics.health.label})`
        : "Not enough data";

    const sections: PdfSectionBlock[] = [
      {
        heading: "Repository Health & Factor Breakdown",
        metrics: [
          { label: "Composite Health Score", value: healthDisplay },
          {
            label: "Analysis Pipeline Coverage",
            value: `${analytics.health.analysisCoveragePercent}%`,
          },
          {
            label: "Missing Signals",
            value:
              analytics.health.missingSignals.length > 0
                ? analytics.health.missingSignals.join(", ")
                : "None (all pipelines completed)",
          },
        ],
        bullets: analytics.health.factors.map(
          (f) =>
            `${f.factor} (weight ${f.weight}%): ${f.available && f.score !== null ? `${f.score}/100` : "Not available"} — ${f.summary}${
              f.deductions.length > 0 ? ` [${f.deductions.join("; ")}]` : ""
            }`,
        ),
      },
      {
        heading: "Code Composition & RAG Index",
        metrics: [
          {
            label: "Source Files",
            value: `${analytics.composition.eligibleFiles} eligible / ${analytics.composition.totalFiles} total (${analytics.composition.analyzableFilesCount} analyzable)`,
          },
          {
            label: "Vector Index Chunks",
            value: `${analytics.composition.indexedChunkCount} indexed (${analytics.composition.embeddingModel ?? "not indexed"})`,
          },
          {
            label: "Languages",
            value:
              analytics.composition.languageDistribution
                .slice(0, 8)
                .map((l) => `${l.language}: ${l.fileCount}`)
                .join(", ") || "None recorded",
          },
        ],
      },
      {
        heading: "Code Intelligence & Change Impact Footprint",
        metrics: [
          {
            label: "Extracted Symbols",
            value: `${analytics.codeIntelligence.totalSymbols} (${analytics.codeIntelligence.exportedSymbolsCount} exported)`,
          },
          {
            label: "Dependencies",
            value: `${analytics.codeIntelligence.totalDependencies} total (${analytics.codeIntelligence.internalDependencies} internal, ${analytics.codeIntelligence.externalDependencies} external, ${analytics.codeIntelligence.unresolvedDependencies} unresolved)`,
          },
          {
            label: "Circular Dependency SCCs",
            value: String(analytics.codeIntelligence.cycleCount),
          },
          {
            label: "Measured Quality Files",
            value: analytics.codeQuality.hasQualityMetrics
              ? `${analytics.codeQuality.measuredFileCount} files, Avg Maintainability ${analytics.codeQuality.avgMaintainabilityIndex ?? "N/A"}, Duplicate Blocks ${analytics.codeQuality.totalDuplicateBlocks}`
              : "Not analyzed",
          },
        ],
        bullets: analytics.codeIntelligence.mostConnectedFiles.map(
          (m) =>
            `High-centrality module: ${m.relativePath} (${m.incomingCount} incoming / ${m.outgoingCount} outgoing edges)`,
        ),
      },
      {
        heading: "Static Security Analysis Summary",
        metrics: [
          {
            label: "Unique Findings",
            value: String(analytics.securitySummary.totalUniqueFindings),
          },
          { label: "Open / Confirmed", value: String(analytics.securitySummary.openFindings) },
          { label: "Fixed / Ignored", value: String(analytics.securitySummary.resolvedFindings) },
        ],
        bullets:
          topSecFindings.length > 0
            ? topSecFindings.map(
                (f) =>
                  `[${f.severity} · ${f.category} · ${f.status}] ${f.relativePath}:L${f.startLine} — ${f.title} (${f.ruleId})`,
              )
            : ["No static security findings recorded for this scope."],
      },
    ];

    if (input.reportType === "COMBINED_INTELLIGENCE") {
      sections.push({
        heading: "AI Code Review Summary & Top Findings",
        metrics: [
          {
            label: "Review Sessions",
            value: `${analytics.reviewSummary.completedSessions} completed / ${analytics.reviewSummary.totalSessions} total`,
          },
          {
            label: "Latest Review Findings",
            value: `${analytics.reviewSummary.latestReviewFindingsOpen} open / ${analytics.reviewSummary.latestReviewFindingsTotal} total`,
          },
          {
            label: "Refactoring / Proposed Patches",
            value: `${analytics.reviewSummary.totalRecommendations} recommendations, ${analytics.reviewSummary.totalPatches} proposal-only patches`,
          },
        ],
        bullets:
          topRevFindings.length > 0
            ? topRevFindings.map(
                (f) =>
                  `[${f.severity} · ${f.category} · ${f.status}] ${f.relativePath}:L${f.startLine} — ${f.title}`,
              )
            : ["No AI code review findings recorded for this scope."],
      });

      sections.push({
        heading: "Refactoring Recommendations",
        bullets:
          topRecs.length > 0
            ? topRecs.map(
                (r) =>
                  `[Complexity ${r.estimatedComplexity} / Risk ${r.riskLevel}] ${r.relativePath}:L${r.startLine} — ${r.title}: ${r.expectedBenefit}`,
              )
            : ["No refactoring recommendations recorded for this scope."],
      });
    }

    sections.push({
      heading: "Methodology, Metric Definitions & Limitations",
      paragraphs: [
        HEALTH_SCORE_FORMULA_DESCRIPTION,
        HEALTH_SCORE_DISCLAIMER,
        history.limitationNotice,
        ...analytics.unavailableMetricsNotice,
      ],
    });

    const buffer = await renderReportPdfBuffer({
      title:
        input.reportType === "COMBINED_INTELLIGENCE"
          ? `Combined Repository Intelligence Report — ${targetRepo.name}`
          : `Repository Health Report — ${targetRepo.name}`,
      subtitle: targetRepo.fullName,
      scopeLabel: `${input.reportType} (${dateRangeLabel})`,
      generatedAtIso,
      executiveSummary: [
        `Repository ${targetRepo.fullName} currently holds ${analytics.composition.eligibleFiles} eligible source file(s), ${analytics.codeIntelligence.totalSymbols} parsed AST symbol(s), ${analytics.securitySummary.openFindings} open static finding(s), and ${analytics.reviewSummary.latestReviewFindingsOpen} open finding(s) in its latest completed AI code review.`,
        `Composite Health Score: ${healthDisplay} (Pipeline Coverage: ${analytics.health.analysisCoveragePercent}%).`,
      ],
      sections,
    });

    return { buffer, contentType: "application/pdf", filename };
  }

  if (input.reportType === "SECURITY") {
    const ownedRepos = await getOwnedRepositoriesBasic(ownerId, targetRepo?.id);
    const repoIds = ownedRepos.map((r) => r.id);
    const repoMap = new Map(ownedRepos.map((r) => [r.id, r]));

    const [secSummary, topFindings] = await Promise.all([
      getSecurityAnalyticsSummary(ownerId, {
        repositoryId: targetRepo?.id,
        from: input.from,
        to: input.to,
        interval: "day",
      }),
      repoIds.length > 0
        ? prisma.scanFinding.findMany({
            where: {
              repositoryId: { in: repoIds },
              ...(dateFilter ? { createdAt: dateFilter } : {}),
            },
            orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              repositoryId: true,
              severity: true,
              category: true,
              status: true,
              ruleId: true,
              relativePath: true,
              startLine: true,
              title: true,
            },
          })
        : [],
    ]);

    const buffer = await renderReportPdfBuffer({
      title: targetRepo
        ? `Security Report — ${targetRepo.name}`
        : "Workspace Security Posture Report",
      subtitle: targetRepo ? targetRepo.fullName : `${ownedRepos.length} owned repository(ies)`,
      scopeLabel: `SECURITY (${dateRangeLabel})`,
      generatedAtIso,
      executiveSummary: [
        `This report summarizes deduplicated static ScanFinding records detected via Semgrep, secret pattern scanning, OSV dependency vulnerability checks, and AST quality metrics.`,
        `Total unique findings in scope: ${secSummary.kpis.totalFindings} (${secSummary.kpis.openFindings} OPEN, ${secSummary.kpis.confirmedFindings} CONFIRMED, ${secSummary.kpis.resolvedFindings} FIXED/IGNORED).`,
      ],
      sections: [
        {
          heading: "Security KPI Breakdown",
          metrics: [
            {
              label: "Critical / High",
              value: `${secSummary.kpis.criticalFindings} CRITICAL, ${secSummary.kpis.highFindings} HIGH`,
            },
            {
              label: "Medium / Low / Info",
              value: `${secSummary.kpis.mediumFindings} MEDIUM, ${secSummary.kpis.lowFindings} LOW, ${secSummary.kpis.infoFindings} INFO`,
            },
            {
              label: "Dependency Vulnerabilities (OSV)",
              value: String(secSummary.kpis.dependencyVulnerabilities),
            },
            { label: "Secret Detections (Masked)", value: String(secSummary.kpis.secretFindings) },
          ],
        },
        {
          heading: "Top Persisted Findings (Metadata Only, No Raw Secrets)",
          bullets:
            topFindings.length > 0
              ? topFindings.map(
                  (f) =>
                    `[${f.severity} · ${f.status}] ${repoMap.get(f.repositoryId)?.name ?? "repo"} · ${f.relativePath}:L${f.startLine} — ${f.title} (${f.ruleId})`,
                )
              : ["No security findings recorded in the selected scope."],
        },
        {
          heading: "Methodology & Limitations",
          paragraphs: [
            "Static scanner findings are deduplicated per repository by deterministic fingerprint. Raw secrets and source file contents are excluded from exported reports by design.",
          ],
        },
      ],
    });

    return { buffer, contentType: "application/pdf", filename };
  }

  // AI_CODE_REVIEW PDF
  const ownedRepos = await getOwnedRepositoriesBasic(ownerId, targetRepo?.id);
  const repoIds = ownedRepos.map((r) => r.id);
  const repoMap = new Map(ownedRepos.map((r) => [r.id, r]));

  const [reviewSummary, topFindings, topRecs] = await Promise.all([
    getCodeReviewAnalyticsSummary(ownerId, {
      repositoryId: targetRepo?.id,
      from: input.from,
      to: input.to,
      interval: "day",
    }),
    repoIds.length > 0
      ? prisma.reviewFinding.findMany({
          where: {
            repositoryId: { in: repoIds },
            review: { ownerId },
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
          take: 20,
          select: {
            repositoryId: true,
            severity: true,
            category: true,
            status: true,
            relativePath: true,
            startLine: true,
            title: true,
            recommendedFix: true,
          },
        })
      : [],
    repoIds.length > 0
      ? prisma.refactoringRecommendation.findMany({
          where: {
            repositoryId: { in: repoIds },
            review: { ownerId },
            ...(dateFilter ? { createdAt: dateFilter } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: 15,
          select: {
            repositoryId: true,
            title: true,
            estimatedComplexity: true,
            riskLevel: true,
            relativePath: true,
            startLine: true,
            expectedBenefit: true,
          },
        })
      : [],
  ]);

  const buffer = await renderReportPdfBuffer({
    title: targetRepo
      ? `AI Code Review Report — ${targetRepo.name}`
      : "Workspace AI Code Review Report",
    subtitle: targetRepo ? targetRepo.fullName : `${ownedRepos.length} owned repository(ies)`,
    scopeLabel: `AI_CODE_REVIEW (${dateRangeLabel})`,
    generatedAtIso,
    executiveSummary: [
      `Total AI review sessions: ${reviewSummary.sessions.total} (${reviewSummary.sessions.completed} COMPLETED, ${reviewSummary.sessions.failed} FAILED, ${reviewSummary.sessions.cancelled} CANCELLED).`,
      `Latest completed review active findings: ${reviewSummary.uniqueCurrentFindings.open} OPEN out of ${reviewSummary.uniqueCurrentFindings.total} unique findings (${reviewSummary.historicalFindingsCount} total historical rows across all sessions).`,
    ],
    sections: [
      {
        heading: "Recommendations & Proposal-Only Patches",
        metrics: [
          {
            label: "Refactoring Recommendations",
            value: String(reviewSummary.recommendations.total),
          },
          {
            label: "Proposed Patches",
            value: `${reviewSummary.patches.total} total (${reviewSummary.patches.appliedCount} auto-applied; all patches remain proposal-only)`,
          },
        ],
      },
      {
        heading: "Top AI Review Findings",
        bullets:
          topFindings.length > 0
            ? topFindings.map(
                (f) =>
                  `[${f.severity} · ${f.category} · ${f.status}] ${repoMap.get(f.repositoryId)?.name ?? "repo"} · ${f.relativePath}:L${f.startLine} — ${f.title}`,
              )
            : ["No AI review findings recorded in the selected scope."],
      },
      {
        heading: "Refactoring Recommendations",
        bullets:
          topRecs.length > 0
            ? topRecs.map(
                (r) =>
                  `[${r.estimatedComplexity}/${r.riskLevel}] ${repoMap.get(r.repositoryId)?.name ?? "repo"} · ${r.relativePath}:L${r.startLine} — ${r.title}: ${r.expectedBenefit}`,
              )
            : ["No refactoring recommendations recorded in the selected scope."],
      },
    ],
  });

  return { buffer, contentType: "application/pdf", filename };
}
