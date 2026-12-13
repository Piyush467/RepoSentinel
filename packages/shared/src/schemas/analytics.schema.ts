import { z } from "zod";
import { codeIntelligenceStatusSchema } from "./code-intelligence.schema.js";
import {
  codeReviewStatusSchema,
  patchValidationStatusSchema,
  refactorComplexityRiskSchema,
  reviewFindingCategorySchema,
  reviewFindingStatusSchema,
} from "./code-review.schema.js";
import { indexingRunStatusSchema } from "./rag.schema.js";
import { ingestionStatusSchema, paginationMetaSchema } from "./repository.schema.js";
import {
  findingCategorySchema,
  findingSeveritySchema,
  findingStatusSchema,
  findingToolSchema,
  securityScanStatusSchema,
} from "./security.schema.js";

export const analyticsIntervalSchema = z.enum(["day", "week", "month"]);
export const healthBandSchema = z.enum(["HEALTHY", "MODERATE", "ATTENTION", "INSUFFICIENT_DATA"]);

const optionalIsoDateSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), "Invalid ISO date string")
    .optional(),
);

const optionalCuidSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().cuid("Invalid identifier").optional(),
);

export function validateBoundedDateRange(
  fromRaw: string | undefined,
  toRaw: string | undefined,
  ctx: z.RefinementCtx,
): void {
  if (!fromRaw && !toRaw) return;
  const fromDate = fromRaw ? new Date(fromRaw) : null;
  const toDate = toRaw ? new Date(toRaw) : null;
  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["from"],
      message: "'from' date must be before or equal to 'to' date",
    });
    return;
  }
  if (fromDate && toDate) {
    const diffDays = (toDate.getTime() - fromDate.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays > 365) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to"],
        message: "Date range cannot exceed 365 days",
      });
    }
  }
}

export const analyticsFilterQuerySchema = z
  .object({
    repositoryId: optionalCuidSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
    interval: analyticsIntervalSchema.default("day"),
  })
  .superRefine((val, ctx) => {
    validateBoundedDateRange(val.from, val.to, ctx);
  });

export const securityAnalyticsFindingsQuerySchema = z
  .object({
    repositoryId: optionalCuidSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
    severity: findingSeveritySchema.optional(),
    category: findingCategorySchema.optional(),
    status: findingStatusSchema.optional(),
    search: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().max(150).optional(),
    ),
    sortBy: z.enum(["createdAt", "updatedAt", "severity", "title"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .superRefine((val, ctx) => {
    validateBoundedDateRange(val.from, val.to, ctx);
  });

export const analyticsActivityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const reportTypeSchema = z.enum([
  "REPOSITORY_HEALTH",
  "SECURITY",
  "AI_CODE_REVIEW",
  "COMBINED_INTELLIGENCE",
  "REFACTORING_RECOMMENDATIONS",
]);

export const reportFormatSchema = z.enum(["PDF", "CSV"]);

export const generateReportRequestSchema = z
  .object({
    reportType: reportTypeSchema,
    format: reportFormatSchema,
    repositoryId: optionalCuidSchema,
    from: optionalIsoDateSchema,
    to: optionalIsoDateSchema,
  })
  .superRefine((val, ctx) => {
    validateBoundedDateRange(val.from, val.to, ctx);
    if (val.format === "PDF" && val.reportType === "REFACTORING_RECOMMENDATIONS") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reportType"],
        message:
          "REFACTORING_RECOMMENDATIONS report is only exported as CSV; use AI_CODE_REVIEW or COMBINED_INTELLIGENCE for PDF.",
      });
    }
    if (
      val.format === "PDF" &&
      (val.reportType === "REPOSITORY_HEALTH" || val.reportType === "COMBINED_INTELLIGENCE") &&
      !val.repositoryId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["repositoryId"],
        message: "repositoryId is required for repository-level PDF reports",
      });
    }
  });

export const healthFactorBreakdownSchema = z.object({
  factor: z.string(),
  key: z.enum(["SECURITY", "CODE_QUALITY", "ARCHITECTURE", "AI_REVIEW"]),
  available: z.boolean(),
  weight: z.number(),
  score: z.number().nullable(),
  summary: z.string(),
  deductions: z.array(z.string()),
});

export const repositoryHealthScoreSchema = z.object({
  repositoryId: z.string(),
  repositoryName: z.string(),
  fullName: z.string(),
  status: z.enum(["SCORED", "INSUFFICIENT_DATA"]),
  band: healthBandSchema,
  label: z.string(),
  score: z.number().min(0).max(100).nullable(),
  analysisCoveragePercent: z.number().min(0).max(100),
  missingSignals: z.array(z.string()),
  disclaimer: z.string(),
  formulaDescription: z.string(),
  factors: z.array(healthFactorBreakdownSchema),
  counts: z.object({
    openSecurityFindings: z.number().int().nonnegative(),
    criticalHighSecurityFindings: z.number().int().nonnegative(),
    openReviewFindings: z.number().int().nonnegative(),
    dependencyCycles: z.number().int().nonnegative(),
    highComplexityFiles: z.number().int().nonnegative(),
  }),
  updatedAt: z.string(),
});

export const analyticsActivityItemSchema = z.object({
  id: z.string(),
  type: z.enum(["REPOSITORY", "CODE_INTELLIGENCE", "SECURITY_SCAN", "RAG_INDEX", "CODE_REVIEW"]),
  repositoryId: z.string(),
  repositoryName: z.string(),
  title: z.string(),
  status: z.string(),
  timestamp: z.string(),
  details: z.string(),
});

export const globalAnalyticsOverviewResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    kpis: z.object({
      totalRepositories: z.number().int().nonnegative(),
      analyzedRepositories: z.number().int().nonnegative(),
      totalSourceFiles: z.number().int().nonnegative(),
      totalIndexedChunks: z.number().int().nonnegative(),
      securityFindingsTotal: z.number().int().nonnegative(),
      securityFindingsOpen: z.number().int().nonnegative(),
      securityFindingsResolved: z.number().int().nonnegative(),
      securityCriticalHighOpen: z.number().int().nonnegative(),
      codeReviewSessionsTotal: z.number().int().nonnegative(),
      codeReviewSessionsCompleted: z.number().int().nonnegative(),
      reviewFindingsHistoricalTotal: z.number().int().nonnegative(),
      reviewFindingsUniqueCurrentTotal: z.number().int().nonnegative(),
      reviewFindingsUniqueCurrentOpen: z.number().int().nonnegative(),
    }),
    healthSummary: z.object({
      scoredRepositoryCount: z.number().int().nonnegative(),
      insufficientDataCount: z.number().int().nonnegative(),
      averageScore: z.number().min(0).max(100).nullable(),
      distribution: z.object({
        HEALTHY: z.number().int().nonnegative(),
        MODERATE: z.number().int().nonnegative(),
        ATTENTION: z.number().int().nonnegative(),
        INSUFFICIENT_DATA: z.number().int().nonnegative(),
      }),
    }),
    repositoriesRequiringAttention: z.array(repositoryHealthScoreSchema),
    recentSecurityFindings: z.array(
      z.object({
        id: z.string(),
        repositoryId: z.string(),
        repositoryName: z.string(),
        title: z.string(),
        severity: findingSeveritySchema,
        category: findingCategorySchema,
        status: findingStatusSchema,
        relativePath: z.string(),
        startLine: z.number().int().positive(),
        createdAt: z.string(),
      }),
    ),
    recentCodeReviews: z.array(
      z.object({
        id: z.string(),
        repositoryId: z.string(),
        repositoryName: z.string(),
        scope: z.string(),
        status: codeReviewStatusSchema,
        findingsCount: z.number().int().nonnegative(),
        recommendationsCount: z.number().int().nonnegative(),
        createdAt: z.string(),
        completedAt: z.string().nullable(),
      }),
    ),
    recentActivity: z.array(analyticsActivityItemSchema),
    latestPipelineStatuses: z.array(
      z.object({
        repositoryId: z.string(),
        repositoryName: z.string(),
        ingestionStatus: ingestionStatusSchema,
        codeIntelligenceStatus: codeIntelligenceStatusSchema.nullable(),
        securityScanStatus: securityScanStatusSchema.nullable(),
        ragIndexStatus: indexingRunStatusSchema.nullable(),
        updatedAt: z.string(),
      }),
    ),
  }),
  timestamp: z.string(),
});

export const repositoryHealthListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(repositoryHealthScoreSchema),
  }),
  timestamp: z.string(),
});

export const analyticsActivityResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(analyticsActivityItemSchema),
  }),
  timestamp: z.string(),
});

export const repositoryAnalyticsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repository: z.object({
      id: z.string(),
      name: z.string(),
      fullName: z.string(),
      status: ingestionStatusSchema,
      codeIntelligenceStatus: codeIntelligenceStatusSchema.nullable(),
      securityScanStatus: securityScanStatusSchema.nullable(),
      ragIndexStatus: indexingRunStatusSchema.nullable(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
    composition: z.object({
      totalFiles: z.number().int().nonnegative(),
      eligibleFiles: z.number().int().nonnegative(),
      analyzableFilesCount: z.number().int().nonnegative(),
      totalSourceSizeBytes: z.number().int().nonnegative(),
      languageDistribution: z.array(
        z.object({
          language: z.string(),
          fileCount: z.number().int().nonnegative(),
          sizeBytes: z.number().int().nonnegative(),
        }),
      ),
      extensionDistribution: z.array(
        z.object({
          extension: z.string(),
          fileCount: z.number().int().nonnegative(),
        }),
      ),
      indexedChunkCount: z.number().int().nonnegative(),
      failedChunkCount: z.number().int().nonnegative(),
      embeddingModel: z.string().nullable(),
      lastIndexedAt: z.string().nullable(),
    }),
    codeIntelligence: z.object({
      hasAnalysis: z.boolean(),
      lastAnalyzedAt: z.string().nullable(),
      totalSymbols: z.number().int().nonnegative(),
      exportedSymbolsCount: z.number().int().nonnegative(),
      symbolsByKind: z.array(
        z.object({
          kind: z.string(),
          count: z.number().int().nonnegative(),
        }),
      ),
      totalDependencies: z.number().int().nonnegative(),
      internalDependencies: z.number().int().nonnegative(),
      externalDependencies: z.number().int().nonnegative(),
      unresolvedDependencies: z.number().int().nonnegative(),
      cycleCount: z.number().int().nonnegative(),
      mostConnectedFiles: z.array(
        z.object({
          fileId: z.string(),
          relativePath: z.string(),
          language: z.string(),
          incomingCount: z.number().int().nonnegative(),
          outgoingCount: z.number().int().nonnegative(),
          totalDegree: z.number().int().nonnegative(),
        }),
      ),
    }),
    codeQuality: z.object({
      hasQualityMetrics: z.boolean(),
      measuredFileCount: z.number().int().nonnegative(),
      totalLineCount: z.number().int().nonnegative(),
      totalFunctions: z.number().int().nonnegative(),
      avgMaintainabilityIndex: z.number().nullable(),
      avgCyclomaticComplexity: z.number().nullable(),
      maxCyclomaticComplexity: z.number().int().nullable(),
      totalDuplicateBlocks: z.number().int().nonnegative(),
      complexityDistribution: z.array(
        z.object({
          bucket: z.string(),
          count: z.number().int().nonnegative(),
        }),
      ),
      complexityHotspots: z.array(
        z.object({
          fileId: z.string(),
          relativePath: z.string(),
          language: z.string(),
          lineCount: z.number().int().nonnegative(),
          functionCount: z.number().int().nonnegative(),
          maxCyclomaticComplexity: z.number().int().nonnegative(),
          maxNestingDepth: z.number().int().nonnegative(),
          maintainabilityIndex: z.number().nullable(),
          duplicateBlockCount: z.number().int().nonnegative(),
        }),
      ),
    }),
    securitySummary: z.object({
      hasScan: z.boolean(),
      totalUniqueFindings: z.number().int().nonnegative(),
      openFindings: z.number().int().nonnegative(),
      resolvedFindings: z.number().int().nonnegative(),
      bySeverity: z.record(findingSeveritySchema, z.number().int().nonnegative()),
      byCategory: z.record(findingCategorySchema, z.number().int().nonnegative()),
    }),
    reviewSummary: z.object({
      totalSessions: z.number().int().nonnegative(),
      completedSessions: z.number().int().nonnegative(),
      latestReviewFindingsOpen: z.number().int().nonnegative(),
      latestReviewFindingsTotal: z.number().int().nonnegative(),
      totalRecommendations: z.number().int().nonnegative(),
      totalPatches: z.number().int().nonnegative(),
    }),
    health: repositoryHealthScoreSchema,
    unavailableMetricsNotice: z.array(z.string()),
  }),
  timestamp: z.string(),
});

export const repositoryAnalyticsHistoryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    limitationNotice: z.string(),
    codeIntelligenceRuns: z.array(
      z.object({
        id: z.string(),
        status: codeIntelligenceStatusSchema,
        filesParsed: z.number().int().nonnegative(),
        symbolCount: z.number().int().nonnegative(),
        dependencyCount: z.number().int().nonnegative(),
        cycleCount: z.number().int().nonnegative(),
        timestamp: z.string(),
      }),
    ),
    securityScans: z.array(
      z.object({
        id: z.string(),
        status: securityScanStatusSchema,
        totalFindings: z.number().int().nonnegative(),
        criticalCount: z.number().int().nonnegative(),
        highCount: z.number().int().nonnegative(),
        mediumCount: z.number().int().nonnegative(),
        lowCount: z.number().int().nonnegative(),
        infoCount: z.number().int().nonnegative(),
        timestamp: z.string(),
      }),
    ),
    indexingRuns: z.array(
      z.object({
        id: z.string(),
        status: indexingRunStatusSchema,
        totalChunks: z.number().int().nonnegative(),
        embeddedChunks: z.number().int().nonnegative(),
        skippedUnchangedChunks: z.number().int().nonnegative(),
        timestamp: z.string(),
      }),
    ),
    codeReviews: z.array(
      z.object({
        id: z.string(),
        scope: z.string(),
        status: codeReviewStatusSchema,
        filesReviewed: z.number().int().nonnegative(),
        findingsCount: z.number().int().nonnegative(),
        recommendationsCount: z.number().int().nonnegative(),
        timestamp: z.string(),
      }),
    ),
  }),
  timestamp: z.string(),
});

export const securityAnalyticsSummaryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    dateRange: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
    kpis: z.object({
      totalFindings: z.number().int().nonnegative(),
      criticalFindings: z.number().int().nonnegative(),
      highFindings: z.number().int().nonnegative(),
      mediumFindings: z.number().int().nonnegative(),
      lowFindings: z.number().int().nonnegative(),
      infoFindings: z.number().int().nonnegative(),
      openFindings: z.number().int().nonnegative(),
      confirmedFindings: z.number().int().nonnegative(),
      resolvedFindings: z.number().int().nonnegative(),
      dependencyVulnerabilities: z.number().int().nonnegative(),
      secretFindings: z.number().int().nonnegative(),
      securityCodeFindings: z.number().int().nonnegative(),
      qualityFindings: z.number().int().nonnegative(),
    }),
    bySeverity: z.array(
      z.object({ severity: findingSeveritySchema, count: z.number().int().nonnegative() }),
    ),
    byCategory: z.array(
      z.object({ category: findingCategorySchema, count: z.number().int().nonnegative() }),
    ),
    byStatus: z.array(
      z.object({ status: findingStatusSchema, count: z.number().int().nonnegative() }),
    ),
    byTool: z.array(z.object({ tool: findingToolSchema, count: z.number().int().nonnegative() })),
    repositoryComparison: z.array(
      z.object({
        repositoryId: z.string(),
        repositoryName: z.string(),
        totalFindings: z.number().int().nonnegative(),
        openFindings: z.number().int().nonnegative(),
        criticalHighCount: z.number().int().nonnegative(),
      }),
    ),
    dependencyVulnerabilityDistribution: z.array(
      z.object({ severity: findingSeveritySchema, count: z.number().int().nonnegative() }),
    ),
  }),
  timestamp: z.string(),
});

export const securityAnalyticsTrendsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    interval: analyticsIntervalSchema,
    dateRange: z.object({ from: z.string(), to: z.string() }),
    limitationNotice: z.string(),
    buckets: z.array(
      z.object({
        periodStart: z.string(),
        detectedCount: z.number().int().nonnegative(),
        criticalHighDetected: z.number().int().nonnegative(),
        scanRunsCount: z.number().int().nonnegative(),
        scanReportedTotal: z.number().int().nonnegative(),
      }),
    ),
  }),
  timestamp: z.string(),
});

export const securityAnalyticsFindingsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(
      z.object({
        id: z.string(),
        repositoryId: z.string(),
        repositoryName: z.string(),
        repositoryFullName: z.string(),
        category: findingCategorySchema,
        severity: findingSeveritySchema,
        status: findingStatusSchema,
        tool: findingToolSchema,
        ruleId: z.string(),
        title: z.string(),
        relativePath: z.string(),
        startLine: z.number().int().positive(),
        firstDetectedAt: z.string(),
        lastUpdatedAt: z.string(),
      }),
    ),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const codeReviewAnalyticsSummaryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    dateRange: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
    sessions: z.object({
      total: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      cancelled: z.number().int().nonnegative(),
      active: z.number().int().nonnegative(),
    }),
    historicalFindingsCount: z.number().int().nonnegative(),
    uniqueCurrentFindings: z.object({
      total: z.number().int().nonnegative(),
      open: z.number().int().nonnegative(),
      accepted: z.number().int().nonnegative(),
      dismissed: z.number().int().nonnegative(),
      resolved: z.number().int().nonnegative(),
      bySeverity: z.array(
        z.object({ severity: findingSeveritySchema, count: z.number().int().nonnegative() }),
      ),
      byCategory: z.array(
        z.object({ category: reviewFindingCategorySchema, count: z.number().int().nonnegative() }),
      ),
      byStatus: z.array(
        z.object({ status: reviewFindingStatusSchema, count: z.number().int().nonnegative() }),
      ),
    }),
    recommendations: z.object({
      total: z.number().int().nonnegative(),
      byComplexity: z.array(
        z.object({ level: refactorComplexityRiskSchema, count: z.number().int().nonnegative() }),
      ),
      byRisk: z.array(
        z.object({ level: refactorComplexityRiskSchema, count: z.number().int().nonnegative() }),
      ),
    }),
    patches: z.object({
      total: z.number().int().nonnegative(),
      appliedCount: z.number().int().nonnegative(),
      byValidationStatus: z.array(
        z.object({ status: patchValidationStatusSchema, count: z.number().int().nonnegative() }),
      ),
    }),
    repositoryComparison: z.array(
      z.object({
        repositoryId: z.string(),
        repositoryName: z.string(),
        sessionsCount: z.number().int().nonnegative(),
        latestOpenFindings: z.number().int().nonnegative(),
        recommendationsCount: z.number().int().nonnegative(),
        patchesCount: z.number().int().nonnegative(),
      }),
    ),
    recentReviews: z.array(
      z.object({
        id: z.string(),
        repositoryId: z.string(),
        repositoryName: z.string(),
        scope: z.string(),
        status: codeReviewStatusSchema,
        findingsCount: z.number().int().nonnegative(),
        recommendationsCount: z.number().int().nonnegative(),
        createdAt: z.string(),
        completedAt: z.string().nullable(),
      }),
    ),
  }),
  timestamp: z.string(),
});

export const codeReviewAnalyticsTrendsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    interval: analyticsIntervalSchema,
    dateRange: z.object({ from: z.string(), to: z.string() }),
    limitationNotice: z.string(),
    buckets: z.array(
      z.object({
        periodStart: z.string(),
        sessionsStarted: z.number().int().nonnegative(),
        completedSessions: z.number().int().nonnegative(),
        findingsReported: z.number().int().nonnegative(),
        recommendationsReported: z.number().int().nonnegative(),
      }),
    ),
  }),
  timestamp: z.string(),
});

export type AnalyticsFilterQuery = z.infer<typeof analyticsFilterQuerySchema>;
export type SecurityAnalyticsFindingsQuery = z.infer<typeof securityAnalyticsFindingsQuerySchema>;
export type AnalyticsActivityQuery = z.infer<typeof analyticsActivityQuerySchema>;
export type GenerateReportBody = z.infer<typeof generateReportRequestSchema>;
