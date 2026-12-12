import { z } from "zod";
import { paginationMetaSchema } from "./repository.schema.js";

export const securityScanStatusSchema = z.enum([
  "PENDING",
  "RUNNING_SEMGREP",
  "SCANNING_SECRETS",
  "SCANNING_DEPENDENCIES",
  "COMPUTING_QUALITY",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
]);

export const scannerStageStatusSchema = z.enum([
  "PENDING",
  "COMPLETED",
  "SKIPPED_UNAVAILABLE",
  "FAILED",
]);

export const findingCategorySchema = z.enum([
  "SECURITY",
  "SECRET",
  "DEPENDENCY_VULNERABILITY",
  "CODE_QUALITY",
]);

export const findingSeveritySchema = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]);

export const findingConfidenceSchema = z.enum(["HIGH", "MEDIUM", "LOW"]);

export const findingStatusSchema = z.enum(["OPEN", "CONFIRMED", "FIXED", "IGNORED"]);

export const findingToolSchema = z.enum(["SEMGREP", "SECRET_SCANNER", "OSV", "CODE_QUALITY"]);

export const qualityThresholdsSchema = z.object({
  maxCyclomaticComplexity: z.number().int().positive(),
  maxFunctionLength: z.number().int().positive(),
  maxNestingDepth: z.number().int().positive(),
  maxParameterCount: z.number().int().positive(),
  maxFileLines: z.number().int().positive(),
  duplicateMinTokens: z.number().int().positive(),
});

export const duplicateCodeCandidateSchema = z.object({
  fingerprint: z.string(),
  tokenCount: z.number().int().positive(),
  lineCount: z.number().int().positive(),
  fileA: z.string(),
  startLineA: z.number().int().positive(),
  endLineA: z.number().int().positive(),
  fileB: z.string(),
  startLineB: z.number().int().positive(),
  endLineB: z.number().int().positive(),
});

export const qualityRollupMetricsSchema = z.object({
  analyzedFileCount: z.number().int().nonnegative(),
  astAnalyzedFileCount: z.number().int().nonnegative(),
  textOnlyFileCount: z.number().int().nonnegative(),
  totalLinesOfCode: z.number().int().nonnegative(),
  totalFunctions: z.number().int().nonnegative(),
  maxCyclomaticComplexity: z.number().int().nonnegative(),
  averageCyclomaticComplexity: z.number().nonnegative(),
  maxFunctionLength: z.number().int().nonnegative(),
  maxNestingDepth: z.number().int().nonnegative(),
  maxParameterCount: z.number().int().nonnegative(),
  averageMaintainabilityIndex: z.number().nullable(),
  duplicateCandidateCount: z.number().int().nonnegative(),
  largeFunctionCount: z.number().int().nonnegative(),
  longParameterListCount: z.number().int().nonnegative(),
  duplicateCandidates: z.array(duplicateCodeCandidateSchema),
  thresholds: qualityThresholdsSchema,
});

export const repositoryScanSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  bullJobId: z.string().nullable(),
  status: securityScanStatusSchema,
  progress: z.number().int().min(0).max(100),
  currentStage: z.string().nullable(),
  semgrepStatus: scannerStageStatusSchema,
  secretsStatus: scannerStageStatusSchema,
  osvStatus: scannerStageStatusSchema,
  qualityStatus: scannerStageStatusSchema,
  scannerErrors: z.record(z.string(), z.string()),
  totalFindings: z.number().int().nonnegative(),
  criticalCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  mediumCount: z.number().int().nonnegative(),
  lowCount: z.number().int().nonnegative(),
  infoCount: z.number().int().nonnegative(),
  securityCount: z.number().int().nonnegative(),
  secretCount: z.number().int().nonnegative(),
  vulnerabilityCount: z.number().int().nonnegative(),
  qualityCount: z.number().int().nonnegative(),
  dependenciesScanned: z.number().int().nonnegative(),
  qualityMetrics: qualityRollupMetricsSchema.nullable(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const scanFindingItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  scanId: z.string(),
  category: findingCategorySchema,
  severity: findingSeveritySchema,
  title: z.string(),
  description: z.string(),
  ruleId: z.string(),
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  endColumn: z.number().int().positive().nullable(),
  maskedEvidence: z.string().nullable(),
  fingerprint: z.string(),
  confidence: findingConfidenceSchema,
  tool: findingToolSchema,
  remediation: z.string().nullable(),
  status: findingStatusSchema,
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const fileQualityMetricItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  fileId: z.string(),
  relativePath: z.string(),
  language: z.string(),
  lineCount: z.number().int().nonnegative(),
  functionCount: z.number().int().nonnegative(),
  maxCyclomaticComplexity: z.number().int().nonnegative(),
  avgCyclomaticComplexity: z.number().nonnegative(),
  maxFunctionLength: z.number().int().nonnegative(),
  maxNestingDepth: z.number().int().nonnegative(),
  maxParameterCount: z.number().int().nonnegative(),
  maintainabilityIndex: z.number().nullable(),
  duplicateBlockCount: z.number().int().nonnegative(),
});

export const findingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  category: findingCategorySchema.optional(),
  severity: findingSeveritySchema.optional(),
  status: findingStatusSchema.optional(),
  tool: findingToolSchema.optional(),
  search: z.string().trim().max(150).optional(),
  filePath: z.string().trim().max(260).optional(),
});

export const updateFindingStatusBodySchema = z.object({
  status: findingStatusSchema,
});

export const triggerScanResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    scan: repositoryScanSummarySchema,
  }),
  timestamp: z.string(),
});

export const scanListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    scans: z.array(repositoryScanSummarySchema),
  }),
  timestamp: z.string(),
});

export const scanDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    scan: repositoryScanSummarySchema,
  }),
  timestamp: z.string(),
});

export const findingsListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(scanFindingItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const findingDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    finding: scanFindingItemSchema,
  }),
  timestamp: z.string(),
});

export const securitySummaryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    hasScan: z.boolean(),
    latestScan: repositoryScanSummarySchema.nullable(),
    openFindingsTotal: z.number().int().nonnegative(),
    severityCounts: z.object({
      CRITICAL: z.number().int().nonnegative(),
      HIGH: z.number().int().nonnegative(),
      MEDIUM: z.number().int().nonnegative(),
      LOW: z.number().int().nonnegative(),
      INFO: z.number().int().nonnegative(),
    }),
    categoryCounts: z.object({
      SECURITY: z.number().int().nonnegative(),
      SECRET: z.number().int().nonnegative(),
      DEPENDENCY_VULNERABILITY: z.number().int().nonnegative(),
      CODE_QUALITY: z.number().int().nonnegative(),
    }),
    statusCounts: z.object({
      OPEN: z.number().int().nonnegative(),
      CONFIRMED: z.number().int().nonnegative(),
      FIXED: z.number().int().nonnegative(),
      IGNORED: z.number().int().nonnegative(),
    }),
  }),
  timestamp: z.string(),
});

export const qualitySummaryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    hasScan: z.boolean(),
    latestScan: repositoryScanSummarySchema.nullable(),
    metrics: qualityRollupMetricsSchema.nullable(),
    hotspotFiles: z.array(fileQualityMetricItemSchema),
  }),
  timestamp: z.string(),
});

export type FindingsQuery = z.infer<typeof findingsQuerySchema>;
export type UpdateFindingStatusBody = z.infer<typeof updateFindingStatusBodySchema>;
