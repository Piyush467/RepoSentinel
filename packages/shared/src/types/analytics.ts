import type { CodeIntelligenceStatus } from "./code-intelligence.js";
import type { IndexingRunStatus } from "./rag.js";
import type { IngestionStatus } from "./repository.js";
import type { SecurityScanStatus } from "./security.js";
import type {
  CodeReviewStatus,
  PatchValidationStatus,
  RefactorComplexityRisk,
  ReviewFindingCategory,
  ReviewFindingStatus,
} from "./code-review.js";
import type { FindingCategory, FindingSeverity, FindingStatus, FindingTool } from "./security.js";

export type AnalyticsInterval = "day" | "week" | "month";

export type HealthScoreStatus = "SCORED" | "INSUFFICIENT_DATA";
export type HealthBand = "HEALTHY" | "MODERATE" | "ATTENTION" | "INSUFFICIENT_DATA";

export interface HealthFactorBreakdownItem {
  factor: string;
  key: "SECURITY" | "CODE_QUALITY" | "ARCHITECTURE" | "AI_REVIEW";
  available: boolean;
  weight: number;
  score: number | null;
  summary: string;
  deductions: string[];
}

export interface RepositoryHealthScore {
  repositoryId: string;
  repositoryName: string;
  fullName: string;
  status: HealthScoreStatus;
  band: HealthBand;
  label: string;
  score: number | null;
  analysisCoveragePercent: number;
  missingSignals: string[];
  disclaimer: string;
  formulaDescription: string;
  factors: HealthFactorBreakdownItem[];
  counts: {
    openSecurityFindings: number;
    criticalHighSecurityFindings: number;
    openReviewFindings: number;
    dependencyCycles: number;
    highComplexityFiles: number;
  };
  updatedAt: string;
}

export interface AnalyticsActivityItem {
  id: string;
  type: "REPOSITORY" | "CODE_INTELLIGENCE" | "SECURITY_SCAN" | "RAG_INDEX" | "CODE_REVIEW";
  repositoryId: string;
  repositoryName: string;
  title: string;
  status: string;
  timestamp: string;
  details: string;
}

export interface GlobalExecutiveKpis {
  totalRepositories: number;
  analyzedRepositories: number;
  totalSourceFiles: number;
  totalIndexedChunks: number;
  securityFindingsTotal: number;
  securityFindingsOpen: number;
  securityFindingsResolved: number;
  securityCriticalHighOpen: number;
  codeReviewSessionsTotal: number;
  codeReviewSessionsCompleted: number;
  reviewFindingsHistoricalTotal: number;
  reviewFindingsUniqueCurrentTotal: number;
  reviewFindingsUniqueCurrentOpen: number;
}

export interface GlobalAnalyticsOverviewPayload {
  kpis: GlobalExecutiveKpis;
  healthSummary: {
    scoredRepositoryCount: number;
    insufficientDataCount: number;
    averageScore: number | null;
    distribution: Record<HealthBand, number>;
  };
  repositoriesRequiringAttention: RepositoryHealthScore[];
  recentSecurityFindings: Array<{
    id: string;
    repositoryId: string;
    repositoryName: string;
    title: string;
    severity: FindingSeverity;
    category: FindingCategory;
    status: FindingStatus;
    relativePath: string;
    startLine: number;
    createdAt: string;
  }>;
  recentCodeReviews: Array<{
    id: string;
    repositoryId: string;
    repositoryName: string;
    scope: string;
    status: CodeReviewStatus;
    findingsCount: number;
    recommendationsCount: number;
    createdAt: string;
    completedAt: string | null;
  }>;
  recentActivity: AnalyticsActivityItem[];
  latestPipelineStatuses: Array<{
    repositoryId: string;
    repositoryName: string;
    ingestionStatus: IngestionStatus;
    codeIntelligenceStatus: CodeIntelligenceStatus | null;
    securityScanStatus: SecurityScanStatus | null;
    ragIndexStatus: IndexingRunStatus | null;
    updatedAt: string;
  }>;
}

export interface RepositoryAnalyticsPayload {
  repository: {
    id: string;
    name: string;
    fullName: string;
    status: IngestionStatus;
    codeIntelligenceStatus: CodeIntelligenceStatus | null;
    securityScanStatus: SecurityScanStatus | null;
    ragIndexStatus: IndexingRunStatus | null;
    createdAt: string;
    updatedAt: string;
  };
  composition: {
    totalFiles: number;
    eligibleFiles: number;
    analyzableFilesCount: number;
    totalSourceSizeBytes: number;
    languageDistribution: Array<{ language: string; fileCount: number; sizeBytes: number }>;
    extensionDistribution: Array<{ extension: string; fileCount: number }>;
    indexedChunkCount: number;
    failedChunkCount: number;
    embeddingModel: string | null;
    lastIndexedAt: string | null;
  };
  codeIntelligence: {
    hasAnalysis: boolean;
    lastAnalyzedAt: string | null;
    totalSymbols: number;
    exportedSymbolsCount: number;
    symbolsByKind: Array<{ kind: string; count: number }>;
    totalDependencies: number;
    internalDependencies: number;
    externalDependencies: number;
    unresolvedDependencies: number;
    cycleCount: number;
    mostConnectedFiles: Array<{
      fileId: string;
      relativePath: string;
      language: string;
      incomingCount: number;
      outgoingCount: number;
      totalDegree: number;
    }>;
  };
  codeQuality: {
    hasQualityMetrics: boolean;
    measuredFileCount: number;
    totalLineCount: number;
    totalFunctions: number;
    avgMaintainabilityIndex: number | null;
    avgCyclomaticComplexity: number | null;
    maxCyclomaticComplexity: number | null;
    totalDuplicateBlocks: number;
    complexityDistribution: Array<{ bucket: string; count: number }>;
    complexityHotspots: Array<{
      fileId: string;
      relativePath: string;
      language: string;
      lineCount: number;
      functionCount: number;
      maxCyclomaticComplexity: number;
      maxNestingDepth: number;
      maintainabilityIndex: number | null;
      duplicateBlockCount: number;
    }>;
  };
  securitySummary: {
    hasScan: boolean;
    totalUniqueFindings: number;
    openFindings: number;
    resolvedFindings: number;
    bySeverity: Record<FindingSeverity, number>;
    byCategory: Record<FindingCategory, number>;
  };
  reviewSummary: {
    totalSessions: number;
    completedSessions: number;
    latestReviewFindingsOpen: number;
    latestReviewFindingsTotal: number;
    totalRecommendations: number;
    totalPatches: number;
  };
  health: RepositoryHealthScore;
  unavailableMetricsNotice: string[];
}

export interface RepositoryAnalyticsHistoryPayload {
  repositoryId: string;
  limitationNotice: string;
  codeIntelligenceRuns: Array<{
    id: string;
    status: CodeIntelligenceStatus;
    filesParsed: number;
    symbolCount: number;
    dependencyCount: number;
    cycleCount: number;
    timestamp: string;
  }>;
  securityScans: Array<{
    id: string;
    status: SecurityScanStatus;
    totalFindings: number;
    criticalCount: number;
    highCount: number;
    mediumCount: number;
    lowCount: number;
    infoCount: number;
    timestamp: string;
  }>;
  indexingRuns: Array<{
    id: string;
    status: IndexingRunStatus;
    totalChunks: number;
    embeddedChunks: number;
    skippedUnchangedChunks: number;
    timestamp: string;
  }>;
  codeReviews: Array<{
    id: string;
    scope: string;
    status: CodeReviewStatus;
    filesReviewed: number;
    findingsCount: number;
    recommendationsCount: number;
    timestamp: string;
  }>;
}

export interface SecurityAnalyticsSummaryPayload {
  dateRange: { from: string | null; to: string | null };
  kpis: {
    totalFindings: number;
    criticalFindings: number;
    highFindings: number;
    mediumFindings: number;
    lowFindings: number;
    infoFindings: number;
    openFindings: number;
    confirmedFindings: number;
    resolvedFindings: number;
    dependencyVulnerabilities: number;
    secretFindings: number;
    securityCodeFindings: number;
    qualityFindings: number;
  };
  bySeverity: Array<{ severity: FindingSeverity; count: number }>;
  byCategory: Array<{ category: FindingCategory; count: number }>;
  byStatus: Array<{ status: FindingStatus; count: number }>;
  byTool: Array<{ tool: FindingTool; count: number }>;
  repositoryComparison: Array<{
    repositoryId: string;
    repositoryName: string;
    totalFindings: number;
    openFindings: number;
    criticalHighCount: number;
  }>;
  dependencyVulnerabilityDistribution: Array<{
    severity: FindingSeverity;
    count: number;
  }>;
}

export interface SecurityTrendBucket {
  periodStart: string;
  detectedCount: number;
  criticalHighDetected: number;
  scanRunsCount: number;
  scanReportedTotal: number;
}

export interface SecurityAnalyticsTrendsPayload {
  interval: AnalyticsInterval;
  dateRange: { from: string; to: string };
  limitationNotice: string;
  buckets: SecurityTrendBucket[];
}

export interface CrossRepoSecurityFindingRow {
  id: string;
  repositoryId: string;
  repositoryName: string;
  repositoryFullName: string;
  category: FindingCategory;
  severity: FindingSeverity;
  status: FindingStatus;
  tool: FindingTool;
  ruleId: string;
  title: string;
  relativePath: string;
  startLine: number;
  firstDetectedAt: string;
  lastUpdatedAt: string;
}

export interface CodeReviewAnalyticsSummaryPayload {
  dateRange: { from: string | null; to: string | null };
  sessions: {
    total: number;
    completed: number;
    failed: number;
    cancelled: number;
    active: number;
  };
  historicalFindingsCount: number;
  uniqueCurrentFindings: {
    total: number;
    open: number;
    accepted: number;
    dismissed: number;
    resolved: number;
    bySeverity: Array<{ severity: FindingSeverity; count: number }>;
    byCategory: Array<{ category: ReviewFindingCategory; count: number }>;
    byStatus: Array<{ status: ReviewFindingStatus; count: number }>;
  };
  recommendations: {
    total: number;
    byComplexity: Array<{ level: RefactorComplexityRisk; count: number }>;
    byRisk: Array<{ level: RefactorComplexityRisk; count: number }>;
  };
  patches: {
    total: number;
    appliedCount: number;
    byValidationStatus: Array<{ status: PatchValidationStatus; count: number }>;
  };
  repositoryComparison: Array<{
    repositoryId: string;
    repositoryName: string;
    sessionsCount: number;
    latestOpenFindings: number;
    recommendationsCount: number;
    patchesCount: number;
  }>;
  recentReviews: Array<{
    id: string;
    repositoryId: string;
    repositoryName: string;
    scope: string;
    status: CodeReviewStatus;
    findingsCount: number;
    recommendationsCount: number;
    createdAt: string;
    completedAt: string | null;
  }>;
}

export interface CodeReviewTrendBucket {
  periodStart: string;
  sessionsStarted: number;
  completedSessions: number;
  findingsReported: number;
  recommendationsReported: number;
}

export interface CodeReviewAnalyticsTrendsPayload {
  interval: AnalyticsInterval;
  dateRange: { from: string; to: string };
  limitationNotice: string;
  buckets: CodeReviewTrendBucket[];
}

export type ReportType =
  | "REPOSITORY_HEALTH"
  | "SECURITY"
  | "AI_CODE_REVIEW"
  | "COMBINED_INTELLIGENCE"
  | "REFACTORING_RECOMMENDATIONS";

export type ReportFormat = "PDF" | "CSV";

export interface GenerateReportInput {
  reportType: ReportType;
  format: ReportFormat;
  repositoryId?: string;
  from?: string;
  to?: string;
}
