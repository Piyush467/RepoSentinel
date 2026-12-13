import path from "node:path";
import type { Prisma } from "@prisma/client";
import type {
  AiProviderName,
  ChangeImpactAnalysisPayload,
  ChangeImpactInput,
  CodeReviewDetailPayload,
  CodeReviewSummary,
  CreateCodeReviewInput,
  GeneratePatchInput,
  ListCodeReviewsQuery,
  PaginationMeta,
  ProposedPatchItem,
  RefactoringRecommendationItem,
  ReviewEvidenceReference,
  ReviewFindingItem,
  ReviewFindingsQuery,
  ReviewRecommendationsQuery,
  UpdateReviewFindingStatusInput,
} from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { enqueueCodeReviewJob } from "../../queues/code-review.queue.js";
import {
  analyzeRepositoryChangeImpact,
  generateSafeProposedPatch,
  validateProposedPatchSafely,
} from "../../services/code-review/index.js";
import { isSensitiveFilePath } from "../../services/rag/index.js";
import { AppError } from "../../utils/app-error.js";

const REVIEW_SELECT = {
  id: true,
  repositoryId: true,
  ownerId: true,
  bullJobId: true,
  scope: true,
  targetFileId: true,
  targetPath: true,
  targetSymbolId: true,
  targetSymbolName: true,
  status: true,
  progress: true,
  currentStage: true,
  summary: true,
  filesReviewed: true,
  findingsCount: true,
  recommendationsCount: true,
  criticalCount: true,
  highCount: true,
  mediumCount: true,
  lowCount: true,
  infoCount: true,
  categoryCounts: true,
  provider: true,
  model: true,
  fallbackUsed: true,
  inputTokens: true,
  outputTokens: true,
  totalTokens: true,
  durationMs: true,
  errorMessage: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedReview = Prisma.CodeReviewGetPayload<{
  select: typeof REVIEW_SELECT;
}>;

const FINDING_SELECT = {
  id: true,
  reviewId: true,
  repositoryId: true,
  fileId: true,
  symbolId: true,
  category: true,
  severity: true,
  confidence: true,
  title: true,
  explanation: true,
  whyItMatters: true,
  recommendedFix: true,
  relativePath: true,
  startLine: true,
  endLine: true,
  symbolName: true,
  qualifiedName: true,
  evidenceRefs: true,
  relatedScanFindingIds: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedFinding = Prisma.ReviewFindingGetPayload<{
  select: typeof FINDING_SELECT;
}>;

const RECOMMENDATION_SELECT = {
  id: true,
  reviewId: true,
  repositoryId: true,
  fileId: true,
  symbolId: true,
  title: true,
  problemDescription: true,
  expectedBenefit: true,
  proposedSolution: true,
  affectedFiles: true,
  affectedSymbols: true,
  evidenceRefs: true,
  estimatedComplexity: true,
  riskLevel: true,
  relativePath: true,
  startLine: true,
  endLine: true,
  createdAt: true,
} as const;

type SelectedRecommendation = Prisma.RefactoringRecommendationGetPayload<{
  select: typeof RECOMMENDATION_SELECT;
}>;

const PATCH_SELECT = {
  id: true,
  repositoryId: true,
  reviewId: true,
  findingId: true,
  recommendationId: true,
  fileId: true,
  relativePath: true,
  originalContentHash: true,
  originalSnippet: true,
  proposedReplacement: true,
  startLine: true,
  endLine: true,
  unifiedDiff: true,
  explanation: true,
  validationStatus: true,
  validationMessage: true,
  syntaxChecked: true,
  syntaxValid: true,
  applied: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedPatch = Prisma.ProposedPatchGetPayload<{
  select: typeof PATCH_SELECT;
}>;

function toProviderName(value: string | null): AiProviderName | null {
  return value === "gemini" || value === "ollama" ? value : null;
}

function toStringArray(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function toNumberRecord(value: Prisma.JsonValue): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "number" && Number.isFinite(entry)) {
      result[key] = entry;
    }
  }
  return result;
}

function toEvidenceRefs(value: Prisma.JsonValue): ReviewEvidenceReference[] {
  if (!Array.isArray(value)) return [];
  const refs: ReviewEvidenceReference[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.relativePath === "string" &&
      typeof obj.startLine === "number" &&
      typeof obj.endLine === "number"
    ) {
      refs.push({
        relativePath: obj.relativePath,
        startLine: obj.startLine,
        endLine: obj.endLine,
        symbolName: typeof obj.symbolName === "string" ? obj.symbolName : null,
        snippetExcerpt: typeof obj.snippetExcerpt === "string" ? obj.snippetExcerpt : null,
      });
    }
  }
  return refs;
}

function toReviewSummary(review: SelectedReview): CodeReviewSummary {
  return {
    id: review.id,
    repositoryId: review.repositoryId,
    ownerId: review.ownerId,
    bullJobId: review.bullJobId,
    scope: review.scope,
    targetFileId: review.targetFileId,
    targetPath: review.targetPath,
    targetSymbolId: review.targetSymbolId,
    targetSymbolName: review.targetSymbolName,
    status: review.status,
    progress: review.progress,
    currentStage: review.currentStage,
    summary: review.summary,
    filesReviewed: review.filesReviewed,
    findingsCount: review.findingsCount,
    recommendationsCount: review.recommendationsCount,
    criticalCount: review.criticalCount,
    highCount: review.highCount,
    mediumCount: review.mediumCount,
    lowCount: review.lowCount,
    infoCount: review.infoCount,
    categoryCounts: toNumberRecord(review.categoryCounts),
    provider: toProviderName(review.provider),
    model: review.model,
    fallbackUsed: review.fallbackUsed,
    inputTokens: review.inputTokens,
    outputTokens: review.outputTokens,
    totalTokens: review.totalTokens,
    durationMs: review.durationMs,
    errorMessage: review.errorMessage,
    startedAt: review.startedAt ? review.startedAt.toISOString() : null,
    completedAt: review.completedAt ? review.completedAt.toISOString() : null,
    cancelledAt: review.cancelledAt ? review.cancelledAt.toISOString() : null,
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
  };
}

function toFindingItem(item: SelectedFinding, patchId: string | null): ReviewFindingItem {
  return {
    id: item.id,
    reviewId: item.reviewId,
    repositoryId: item.repositoryId,
    fileId: item.fileId,
    symbolId: item.symbolId,
    category: item.category,
    severity: item.severity,
    confidence: item.confidence,
    title: item.title,
    explanation: item.explanation,
    whyItMatters: item.whyItMatters,
    recommendedFix: item.recommendedFix,
    relativePath: item.relativePath,
    startLine: item.startLine,
    endLine: item.endLine,
    symbolName: item.symbolName,
    qualifiedName: item.qualifiedName,
    evidenceRefs: toEvidenceRefs(item.evidenceRefs),
    relatedScanFindingIds: toStringArray(item.relatedScanFindingIds),
    patchId,
    status: item.status,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function toRecommendationItem(
  item: SelectedRecommendation,
  patchId: string | null,
): RefactoringRecommendationItem {
  return {
    id: item.id,
    reviewId: item.reviewId,
    repositoryId: item.repositoryId,
    fileId: item.fileId,
    symbolId: item.symbolId,
    title: item.title,
    problemDescription: item.problemDescription,
    expectedBenefit: item.expectedBenefit,
    proposedSolution: item.proposedSolution,
    affectedFiles: toStringArray(item.affectedFiles),
    affectedSymbols: toStringArray(item.affectedSymbols),
    evidenceRefs: toEvidenceRefs(item.evidenceRefs),
    estimatedComplexity: item.estimatedComplexity,
    riskLevel: item.riskLevel,
    relativePath: item.relativePath,
    startLine: item.startLine,
    endLine: item.endLine,
    patchId,
    createdAt: item.createdAt.toISOString(),
  };
}

function toPatchItem(item: SelectedPatch): ProposedPatchItem {
  return {
    id: item.id,
    repositoryId: item.repositoryId,
    reviewId: item.reviewId,
    findingId: item.findingId,
    recommendationId: item.recommendationId,
    fileId: item.fileId,
    relativePath: item.relativePath,
    originalContentHash: item.originalContentHash,
    originalSnippet: item.originalSnippet,
    proposedReplacement: item.proposedReplacement,
    startLine: item.startLine,
    endLine: item.endLine,
    unifiedDiff: item.unifiedDiff,
    explanation: item.explanation,
    validationStatus: item.validationStatus,
    validationMessage: item.validationMessage,
    syntaxChecked: item.syntaxChecked,
    syntaxValid: item.syntaxValid,
    applied: item.applied,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function buildPagination(page: number, limit: number, totalItems: number): PaginationMeta {
  return {
    page,
    limit,
    totalItems,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      status: true,
      name: true,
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

async function assertOwnedReview(ownerId: string, repositoryId: string, reviewId: string) {
  await assertOwnedRepository(ownerId, repositoryId);

  const review = await prisma.codeReview.findFirst({
    where: { id: reviewId, repositoryId, ownerId },
    select: REVIEW_SELECT,
  });

  if (!review) {
    throw new AppError({
      message: "Code review not found",
      statusCode: 404,
      code: "CODE_REVIEW_NOT_FOUND",
    });
  }

  return review;
}

function normalizeDirectoryTarget(rawTargetPath: string): string {
  const normalized = path.posix
    .normalize(rawTargetPath.replace(/\\/g, "/"))
    .replace(/^\/+|\/+$/g, "");
  if (
    !normalized ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("/../")
  ) {
    throw new AppError({
      message: "Invalid directory target path",
      statusCode: 400,
      code: "INVALID_DIRECTORY_TARGET",
    });
  }
  return normalized;
}

export async function createOwnedCodeReview(
  ownerId: string,
  repositoryId: string,
  input: CreateCodeReviewInput,
): Promise<CodeReviewSummary> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must be completed before running an AI code review",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  let resolvedTargetFileId: string | null = null;
  let resolvedTargetPath: string | null = null;
  let resolvedTargetSymbolId: string | null = null;
  let resolvedTargetSymbolName: string | null = null;

  if (input.scope === "FILE" && input.targetFileId) {
    const file = await prisma.repositoryFile.findFirst({
      where: { id: input.targetFileId, repositoryId, isAnalyzable: true },
      select: { id: true, relativePath: true },
    });

    if (!file) {
      throw new AppError({
        message: "Target repository file not found or not analyzable",
        statusCode: 404,
        code: "REPOSITORY_FILE_NOT_FOUND",
      });
    }

    if (isSensitiveFilePath(file.relativePath).sensitive) {
      throw new AppError({
        message: "Target file is sensitive or excluded from AI code review",
        statusCode: 400,
        code: "SENSITIVE_FILE_EXCLUDED",
      });
    }

    resolvedTargetFileId = file.id;
    resolvedTargetPath = file.relativePath;
  } else if (input.scope === "DIRECTORY" && input.targetPath) {
    const normalizedDir = normalizeDirectoryTarget(input.targetPath);
    const matchingCount = await prisma.repositoryFile.count({
      where: {
        repositoryId,
        isAnalyzable: true,
        OR: [
          { relativePath: { startsWith: `${normalizedDir}/` } },
          { relativePath: normalizedDir },
        ],
      },
    });

    if (matchingCount === 0) {
      throw new AppError({
        message: "No eligible files found in the specified directory path",
        statusCode: 404,
        code: "DIRECTORY_NOT_FOUND",
      });
    }

    resolvedTargetPath = normalizedDir;
  } else if (input.scope === "SYMBOL" && input.targetSymbolId) {
    const symbol = await prisma.codeSymbol.findFirst({
      where: { id: input.targetSymbolId, repositoryId },
      select: {
        id: true,
        fileId: true,
        name: true,
        qualifiedName: true,
        relativePath: true,
      },
    });

    if (!symbol) {
      throw new AppError({
        message: "Target code symbol not found in this repository",
        statusCode: 404,
        code: "CODE_SYMBOL_NOT_FOUND",
      });
    }

    resolvedTargetFileId = symbol.fileId;
    resolvedTargetPath = symbol.relativePath;
    resolvedTargetSymbolId = symbol.id;
    resolvedTargetSymbolName = symbol.qualifiedName || symbol.name;
  }

  const created = await prisma.codeReview.create({
    data: {
      repositoryId,
      ownerId,
      scope: input.scope,
      targetFileId: resolvedTargetFileId,
      targetPath: resolvedTargetPath,
      targetSymbolId: resolvedTargetSymbolId,
      targetSymbolName: resolvedTargetSymbolName,
      status: "QUEUED",
      progress: 5,
      currentStage: "QUEUED",
    },
    select: REVIEW_SELECT,
  });

  try {
    const bullJobId = await enqueueCodeReviewJob({
      repositoryId,
      reviewId: created.id,
    });

    const updated = await prisma.codeReview.update({
      where: { id: created.id },
      data: { bullJobId },
      select: REVIEW_SELECT,
    });

    return toReviewSummary(updated);
  } catch {
    await prisma.codeReview.update({
      where: { id: created.id },
      data: {
        status: "FAILED",
        currentStage: "QUEUE_FAILED",
        errorMessage: "Code review queue is currently unavailable. Verify Redis is running.",
        completedAt: new Date(),
      },
    });

    throw new AppError({
      message: "Code review queue is currently unavailable. Verify Redis is running.",
      statusCode: 503,
      code: "CODE_REVIEW_QUEUE_UNAVAILABLE",
    });
  }
}

export async function listOwnedCodeReviews(
  ownerId: string,
  repositoryId: string,
  query: ListCodeReviewsQuery,
): Promise<{ items: CodeReviewSummary[]; pagination: PaginationMeta }> {
  await assertOwnedRepository(ownerId, repositoryId);

  const where: Prisma.CodeReviewWhereInput = { repositoryId, ownerId };
  const skip = (query.page - 1) * query.limit;

  const [totalItems, rows] = await prisma.$transaction([
    prisma.codeReview.count({ where }),
    prisma.codeReview.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: query.limit,
      select: REVIEW_SELECT,
    }),
  ]);

  return {
    items: rows.map(toReviewSummary),
    pagination: buildPagination(query.page, query.limit, totalItems),
  };
}

export async function getOwnedCodeReviewDetail(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
): Promise<CodeReviewDetailPayload> {
  const review = await assertOwnedReview(ownerId, repositoryId, reviewId);

  const [findings, recommendations, patches] = await prisma.$transaction([
    prisma.reviewFinding.findMany({
      where: { reviewId, repositoryId },
      orderBy: [{ severity: "asc" }, { relativePath: "asc" }, { startLine: "asc" }],
      select: FINDING_SELECT,
    }),
    prisma.refactoringRecommendation.findMany({
      where: { reviewId, repositoryId },
      orderBy: [{ riskLevel: "asc" }, { relativePath: "asc" }, { startLine: "asc" }],
      select: RECOMMENDATION_SELECT,
    }),
    prisma.proposedPatch.findMany({
      where: { reviewId, repositoryId },
      orderBy: { createdAt: "desc" },
      select: PATCH_SELECT,
    }),
  ]);

  const patchByFindingId = new Map<string, string>();
  const patchByRecId = new Map<string, string>();
  for (const patch of patches) {
    if (patch.findingId && !patchByFindingId.has(patch.findingId)) {
      patchByFindingId.set(patch.findingId, patch.id);
    }
    if (patch.recommendationId && !patchByRecId.has(patch.recommendationId)) {
      patchByRecId.set(patch.recommendationId, patch.id);
    }
  }

  return {
    review: toReviewSummary(review),
    findings: findings.map((f) => toFindingItem(f, patchByFindingId.get(f.id) ?? null)),
    recommendations: recommendations.map((r) =>
      toRecommendationItem(r, patchByRecId.get(r.id) ?? null),
    ),
    patches: patches.map(toPatchItem),
  };
}

export async function cancelOwnedCodeReview(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
): Promise<CodeReviewSummary> {
  const review = await assertOwnedReview(ownerId, repositoryId, reviewId);

  if (review.status !== "QUEUED" && review.status !== "RUNNING") {
    throw new AppError({
      message: `Cannot cancel a code review in ${review.status} state`,
      statusCode: 400,
      code: "REVIEW_NOT_CANCELLABLE",
    });
  }

  const updated = await prisma.codeReview.update({
    where: { id: review.id },
    data: {
      status: "CANCELLED",
      currentStage: "CANCELLED",
      cancelledAt: new Date(),
      completedAt: new Date(),
    },
    select: REVIEW_SELECT,
  });

  return toReviewSummary(updated);
}

export async function listOwnedReviewFindings(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
  query: ReviewFindingsQuery,
): Promise<{ items: ReviewFindingItem[]; pagination: PaginationMeta }> {
  await assertOwnedReview(ownerId, repositoryId, reviewId);

  const where: Prisma.ReviewFindingWhereInput = {
    reviewId,
    repositoryId,
    ...(query.severity ? { severity: query.severity } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { explanation: { contains: query.search, mode: "insensitive" } },
            { relativePath: { contains: query.search, mode: "insensitive" } },
            { symbolName: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [totalItems, findings, patches] = await prisma.$transaction([
    prisma.reviewFinding.count({ where }),
    prisma.reviewFinding.findMany({
      where,
      orderBy: [{ severity: "asc" }, { relativePath: "asc" }, { startLine: "asc" }],
      skip,
      take: query.limit,
      select: FINDING_SELECT,
    }),
    prisma.proposedPatch.findMany({
      where: { reviewId, repositoryId, findingId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { id: true, findingId: true },
    }),
  ]);

  const patchByFindingId = new Map<string, string>();
  for (const patch of patches) {
    if (patch.findingId && !patchByFindingId.has(patch.findingId)) {
      patchByFindingId.set(patch.findingId, patch.id);
    }
  }

  return {
    items: findings.map((f) => toFindingItem(f, patchByFindingId.get(f.id) ?? null)),
    pagination: buildPagination(query.page, query.limit, totalItems),
  };
}

export async function updateOwnedReviewFindingStatus(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
  findingId: string,
  input: UpdateReviewFindingStatusInput,
): Promise<ReviewFindingItem> {
  await assertOwnedReview(ownerId, repositoryId, reviewId);

  const existing = await prisma.reviewFinding.findFirst({
    where: { id: findingId, reviewId, repositoryId },
    select: { id: true },
  });

  if (!existing) {
    throw new AppError({
      message: "Review finding not found",
      statusCode: 404,
      code: "REVIEW_FINDING_NOT_FOUND",
    });
  }

  const [updated, latestPatch] = await prisma.$transaction([
    prisma.reviewFinding.update({
      where: { id: findingId },
      data: { status: input.status },
      select: FINDING_SELECT,
    }),
    prisma.proposedPatch.findFirst({
      where: { findingId, reviewId, repositoryId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
  ]);

  return toFindingItem(updated, latestPatch?.id ?? null);
}

export async function listOwnedRefactoringRecommendations(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
  query: ReviewRecommendationsQuery,
): Promise<{ items: RefactoringRecommendationItem[]; pagination: PaginationMeta }> {
  await assertOwnedReview(ownerId, repositoryId, reviewId);

  const where: Prisma.RefactoringRecommendationWhereInput = { reviewId, repositoryId };
  const skip = (query.page - 1) * query.limit;

  const [totalItems, rows, patches] = await prisma.$transaction([
    prisma.refactoringRecommendation.count({ where }),
    prisma.refactoringRecommendation.findMany({
      where,
      orderBy: [{ riskLevel: "asc" }, { relativePath: "asc" }, { startLine: "asc" }],
      skip,
      take: query.limit,
      select: RECOMMENDATION_SELECT,
    }),
    prisma.proposedPatch.findMany({
      where: { reviewId, repositoryId, recommendationId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { id: true, recommendationId: true },
    }),
  ]);

  const patchByRecId = new Map<string, string>();
  for (const patch of patches) {
    if (patch.recommendationId && !patchByRecId.has(patch.recommendationId)) {
      patchByRecId.set(patch.recommendationId, patch.id);
    }
  }

  return {
    items: rows.map((r) => toRecommendationItem(r, patchByRecId.get(r.id) ?? null)),
    pagination: buildPagination(query.page, query.limit, totalItems),
  };
}

export async function generateOwnedReviewPatch(
  ownerId: string,
  repositoryId: string,
  reviewId: string,
  input: GeneratePatchInput,
): Promise<ProposedPatchItem> {
  await assertOwnedReview(ownerId, repositoryId, reviewId);

  const created = await generateSafeProposedPatch({
    repositoryId,
    reviewId,
    findingId: input.findingId,
    recommendationId: input.recommendationId,
  });

  return toPatchItem(created);
}

export async function getOwnedPatchDetail(
  ownerId: string,
  repositoryId: string,
  patchId: string,
): Promise<ProposedPatchItem> {
  await assertOwnedRepository(ownerId, repositoryId);

  const patch = await prisma.proposedPatch.findFirst({
    where: {
      id: patchId,
      repositoryId,
      review: { ownerId },
    },
    select: PATCH_SELECT,
  });

  if (!patch) {
    throw new AppError({
      message: "Proposed patch not found",
      statusCode: 404,
      code: "PROPOSED_PATCH_NOT_FOUND",
    });
  }

  const liveValidation = await validateProposedPatchSafely({
    repositoryId,
    relativePath: patch.relativePath,
    originalContentHash: patch.originalContentHash,
    startLine: patch.startLine,
    endLine: patch.endLine,
    proposedReplacement: patch.proposedReplacement,
    unifiedDiff: patch.unifiedDiff,
  });

  if (
    liveValidation.validationStatus !== patch.validationStatus ||
    liveValidation.validationMessage !== patch.validationMessage
  ) {
    const refreshed = await prisma.proposedPatch.update({
      where: { id: patch.id },
      data: {
        validationStatus: liveValidation.validationStatus,
        validationMessage: liveValidation.validationMessage,
        syntaxChecked: liveValidation.syntaxChecked,
        syntaxValid: liveValidation.syntaxValid,
        applied: false,
      },
      select: PATCH_SELECT,
    });
    return toPatchItem(refreshed);
  }

  return toPatchItem(patch);
}

export async function validateOwnedPatch(
  ownerId: string,
  repositoryId: string,
  patchId: string,
): Promise<ProposedPatchItem> {
  await assertOwnedRepository(ownerId, repositoryId);

  const patch = await prisma.proposedPatch.findFirst({
    where: {
      id: patchId,
      repositoryId,
      review: { ownerId },
    },
    select: PATCH_SELECT,
  });

  if (!patch) {
    throw new AppError({
      message: "Proposed patch not found",
      statusCode: 404,
      code: "PROPOSED_PATCH_NOT_FOUND",
    });
  }

  const validation = await validateProposedPatchSafely({
    repositoryId,
    relativePath: patch.relativePath,
    originalContentHash: patch.originalContentHash,
    startLine: patch.startLine,
    endLine: patch.endLine,
    proposedReplacement: patch.proposedReplacement,
    unifiedDiff: patch.unifiedDiff,
  });

  const updated = await prisma.proposedPatch.update({
    where: { id: patch.id },
    data: {
      validationStatus: validation.validationStatus,
      validationMessage: validation.validationMessage,
      syntaxChecked: validation.syntaxChecked,
      syntaxValid: validation.syntaxValid,
      applied: false,
    },
    select: PATCH_SELECT,
  });

  return toPatchItem(updated);
}

export async function runOwnedChangeImpactAnalysis(
  ownerId: string,
  repositoryId: string,
  input: ChangeImpactInput,
): Promise<ChangeImpactAnalysisPayload> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must be completed before running change impact analysis",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  return analyzeRepositoryChangeImpact(repositoryId, {
    fileId: input.fileId,
    symbolId: input.symbolId,
  });
}
