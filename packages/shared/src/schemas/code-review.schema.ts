import { z } from "zod";
import { aiProviderNameSchema } from "./ai.schema.js";
import { fileImpactNodeSchema } from "./code-intelligence.schema.js";
import { paginationMetaSchema } from "./repository.schema.js";
import { findingSeveritySchema } from "./security.schema.js";

export const codeReviewScopeSchema = z.enum(["REPOSITORY", "FILE", "DIRECTORY", "SYMBOL"]);

export const codeReviewStatusSchema = z.enum([
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);

export const reviewFindingCategorySchema = z.enum([
  "BUG",
  "SECURITY",
  "PERFORMANCE",
  "ERROR_HANDLING",
  "MAINTAINABILITY",
  "DUPLICATION",
  "ARCHITECTURE",
  "TYPE_SAFETY",
]);

export const reviewFindingStatusSchema = z.enum(["OPEN", "ACCEPTED", "DISMISSED", "RESOLVED"]);

export const refactorComplexityRiskSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);

export const patchValidationStatusSchema = z.enum(["VALID", "SYNTAX_INVALID", "STALE", "REJECTED"]);

export const reviewEvidenceReferenceSchema = z.object({
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  symbolName: z.string().nullable().optional(),
  snippetExcerpt: z.string().nullable().optional(),
});

export const createCodeReviewRequestSchema = z
  .object({
    scope: codeReviewScopeSchema.default("REPOSITORY"),
    targetFileId: z.string().trim().min(1).optional(),
    targetPath: z.string().trim().min(1).max(300).optional(),
    targetSymbolId: z.string().trim().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.scope === "FILE" && !val.targetFileId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetFileId"],
        message: "targetFileId is required when scope is FILE",
      });
    }
    if (val.scope === "DIRECTORY" && !val.targetPath) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetPath"],
        message: "targetPath is required when scope is DIRECTORY",
      });
    }
    if (val.scope === "SYMBOL" && !val.targetSymbolId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetSymbolId"],
        message: "targetSymbolId is required when scope is SYMBOL",
      });
    }
  });

export const listCodeReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const reviewFindingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  severity: findingSeveritySchema.optional(),
  category: reviewFindingCategorySchema.optional(),
  status: reviewFindingStatusSchema.optional(),
  search: z.string().trim().max(150).optional(),
});

export const updateReviewFindingStatusRequestSchema = z.object({
  status: reviewFindingStatusSchema,
});

export const reviewRecommendationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const generatePatchRequestSchema = z
  .object({
    findingId: z.string().trim().min(1).optional(),
    recommendationId: z.string().trim().min(1).optional(),
  })
  .refine((val) => Boolean(val.findingId || val.recommendationId), {
    message: "Either findingId or recommendationId is required",
  });

export const changeImpactRequestSchema = z
  .object({
    fileId: z.string().trim().min(1).optional(),
    symbolId: z.string().trim().min(1).optional(),
  })
  .refine((val) => Boolean(val.fileId || val.symbolId), {
    message: "Either fileId or symbolId is required",
  });

export const codeReviewSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  ownerId: z.string(),
  bullJobId: z.string().nullable(),
  scope: codeReviewScopeSchema,
  targetFileId: z.string().nullable(),
  targetPath: z.string().nullable(),
  targetSymbolId: z.string().nullable(),
  targetSymbolName: z.string().nullable(),
  status: codeReviewStatusSchema,
  progress: z.number().int().min(0).max(100),
  currentStage: z.string().nullable(),
  summary: z.string().nullable(),
  filesReviewed: z.number().int().nonnegative(),
  findingsCount: z.number().int().nonnegative(),
  recommendationsCount: z.number().int().nonnegative(),
  criticalCount: z.number().int().nonnegative(),
  highCount: z.number().int().nonnegative(),
  mediumCount: z.number().int().nonnegative(),
  lowCount: z.number().int().nonnegative(),
  infoCount: z.number().int().nonnegative(),
  categoryCounts: z.record(z.string(), z.number().int().nonnegative()),
  provider: aiProviderNameSchema.nullable(),
  model: z.string().nullable(),
  fallbackUsed: z.boolean(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const reviewFindingItemSchema = z.object({
  id: z.string(),
  reviewId: z.string(),
  repositoryId: z.string(),
  fileId: z.string().nullable(),
  symbolId: z.string().nullable(),
  category: reviewFindingCategorySchema,
  severity: findingSeveritySchema,
  confidence: z.number(),
  title: z.string(),
  explanation: z.string(),
  whyItMatters: z.string(),
  recommendedFix: z.string(),
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  symbolName: z.string().nullable(),
  qualifiedName: z.string().nullable(),
  evidenceRefs: z.array(reviewEvidenceReferenceSchema),
  relatedScanFindingIds: z.array(z.string()),
  patchId: z.string().nullable(),
  status: reviewFindingStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const refactoringRecommendationItemSchema = z.object({
  id: z.string(),
  reviewId: z.string(),
  repositoryId: z.string(),
  fileId: z.string().nullable(),
  symbolId: z.string().nullable(),
  title: z.string(),
  problemDescription: z.string(),
  expectedBenefit: z.string(),
  proposedSolution: z.string(),
  affectedFiles: z.array(z.string()),
  affectedSymbols: z.array(z.string()),
  evidenceRefs: z.array(reviewEvidenceReferenceSchema),
  estimatedComplexity: refactorComplexityRiskSchema,
  riskLevel: refactorComplexityRiskSchema,
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  patchId: z.string().nullable(),
  createdAt: z.string(),
});

export const proposedPatchItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  reviewId: z.string(),
  findingId: z.string().nullable(),
  recommendationId: z.string().nullable(),
  fileId: z.string().nullable(),
  relativePath: z.string(),
  originalContentHash: z.string(),
  originalSnippet: z.string(),
  proposedReplacement: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  unifiedDiff: z.string(),
  explanation: z.string(),
  validationStatus: patchValidationStatusSchema,
  validationMessage: z.string(),
  syntaxChecked: z.boolean(),
  syntaxValid: z.boolean().nullable(),
  applied: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const codeReviewResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({ review: codeReviewSummarySchema }),
  timestamp: z.string(),
});

export const codeReviewListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(codeReviewSummarySchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const codeReviewDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    review: codeReviewSummarySchema,
    findings: z.array(reviewFindingItemSchema),
    recommendations: z.array(refactoringRecommendationItemSchema),
    patches: z.array(proposedPatchItemSchema),
  }),
  timestamp: z.string(),
});

export const reviewFindingsListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(reviewFindingItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const reviewFindingUpdateResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({ finding: reviewFindingItemSchema }),
  timestamp: z.string(),
});

export const refactoringRecommendationsListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(refactoringRecommendationItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const proposedPatchResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({ patch: proposedPatchItemSchema }),
  timestamp: z.string(),
});

export const changeImpactAnalysisResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    targetFile: z.object({
      fileId: z.string(),
      relativePath: z.string(),
      language: z.string(),
    }),
    targetSymbol: z
      .object({
        id: z.string(),
        name: z.string(),
        qualifiedName: z.string(),
        kind: z.string(),
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive(),
      })
      .nullable(),
    directDependents: z.array(fileImpactNodeSchema),
    transitiveDependents: z.array(fileImpactNodeSchema),
    directDependencies: z.array(fileImpactNodeSchema),
    transitiveDependencies: z.array(fileImpactNodeSchema),
    relatedSymbols: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        qualifiedName: z.string(),
        kind: z.string(),
        relativePath: z.string(),
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive(),
      }),
    ),
    cyclesInvolvingTarget: z.array(
      z.object({
        id: z.string(),
        length: z.number().int().positive(),
        files: z.array(
          z.object({
            fileId: z.string(),
            relativePath: z.string(),
            language: z.string(),
          }),
        ),
      }),
    ),
    affectedSecurityFindings: z.array(
      z.object({
        id: z.string(),
        category: z.string(),
        severity: findingSeveritySchema,
        title: z.string(),
        relativePath: z.string(),
        startLine: z.number().int().positive(),
        status: z.string(),
      }),
    ),
    relevantTestFiles: z.array(
      z.object({
        fileId: z.string(),
        relativePath: z.string(),
        language: z.string(),
        matchBasis: z.enum(["IMPORT_GRAPH", "FILENAME_CONVENTION"]),
      }),
    ),
    impactRisk: z.object({
      score: z.number().min(0).max(100),
      level: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
      disclaimer: z.string(),
      formulaDescription: z.string(),
      breakdown: z.array(
        z.object({
          factor: z.string(),
          value: z.number(),
          weight: z.number(),
          points: z.number(),
          description: z.string(),
        }),
      ),
    }),
  }),
  timestamp: z.string(),
});

export type CreateCodeReviewInput = z.infer<typeof createCodeReviewRequestSchema>;
export type ListCodeReviewsQuery = z.infer<typeof listCodeReviewsQuerySchema>;
export type ReviewFindingsQuery = z.infer<typeof reviewFindingsQuerySchema>;
export type UpdateReviewFindingStatusInput = z.infer<typeof updateReviewFindingStatusRequestSchema>;
export type ReviewRecommendationsQuery = z.infer<typeof reviewRecommendationsQuerySchema>;
export type GeneratePatchInput = z.infer<typeof generatePatchRequestSchema>;
export type ChangeImpactInput = z.infer<typeof changeImpactRequestSchema>;
