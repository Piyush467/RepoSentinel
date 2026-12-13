import type {
  ApiSuccessResponse,
  ChangeImpactAnalysisPayload,
  CodeReviewDetailPayload,
  CodeReviewSummary,
  PaginationMeta,
  ProposedPatchItem,
  RefactoringRecommendationItem,
  ReviewFindingItem,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  cancelOwnedCodeReview,
  createOwnedCodeReview,
  generateOwnedReviewPatch,
  getOwnedCodeReviewDetail,
  getOwnedPatchDetail,
  listOwnedCodeReviews,
  listOwnedRefactoringRecommendations,
  listOwnedReviewFindings,
  runOwnedChangeImpactAnalysis,
  updateOwnedReviewFindingStatus,
  validateOwnedPatch,
} from "./code-review.service.js";
import {
  changeImpactRequestSchema,
  createCodeReviewRequestSchema,
  generatePatchRequestSchema,
  listCodeReviewsQuerySchema,
  repoFindingParamSchema,
  repoParamSchema,
  repoPatchParamSchema,
  repoReviewParamSchema,
  reviewFindingsQuerySchema,
  reviewRecommendationsQuerySchema,
  updateReviewFindingStatusRequestSchema,
} from "./code-review.validation.js";

function requireAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError({
      message: "Authentication required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }
  return req.user.id;
}

export async function createCodeReviewHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const body = createCodeReviewRequestSchema.parse(req.body);
  const review = await createOwnedCodeReview(userId, id, body);

  const responseBody: ApiSuccessResponse<{ review: CodeReviewSummary }> = {
    status: "success",
    data: { review },
    timestamp: new Date().toISOString(),
  };

  res.status(202).json(responseBody);
}

export async function listCodeReviewsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = listCodeReviewsQuerySchema.parse(req.query);
  const data = await listOwnedCodeReviews(userId, id, query);

  const responseBody: ApiSuccessResponse<{
    items: CodeReviewSummary[];
    pagination: PaginationMeta;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getCodeReviewDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId } = repoReviewParamSchema.parse(req.params);
  const data = await getOwnedCodeReviewDetail(userId, id, reviewId);

  const responseBody: ApiSuccessResponse<CodeReviewDetailPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function cancelCodeReviewHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId } = repoReviewParamSchema.parse(req.params);
  const review = await cancelOwnedCodeReview(userId, id, reviewId);

  const responseBody: ApiSuccessResponse<{ review: CodeReviewSummary }> = {
    status: "success",
    data: { review },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listReviewFindingsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId } = repoReviewParamSchema.parse(req.params);
  const query = reviewFindingsQuerySchema.parse(req.query);
  const data = await listOwnedReviewFindings(userId, id, reviewId, query);

  const responseBody: ApiSuccessResponse<{
    items: ReviewFindingItem[];
    pagination: PaginationMeta;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function updateReviewFindingStatusHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId, findingId } = repoFindingParamSchema.parse(req.params);
  const body = updateReviewFindingStatusRequestSchema.parse(req.body);
  const finding = await updateOwnedReviewFindingStatus(userId, id, reviewId, findingId, body);

  const responseBody: ApiSuccessResponse<{ finding: ReviewFindingItem }> = {
    status: "success",
    data: { finding },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listRefactoringRecommendationsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId } = repoReviewParamSchema.parse(req.params);
  const query = reviewRecommendationsQuerySchema.parse(req.query);
  const data = await listOwnedRefactoringRecommendations(userId, id, reviewId, query);

  const responseBody: ApiSuccessResponse<{
    items: RefactoringRecommendationItem[];
    pagination: PaginationMeta;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function generatePatchHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, reviewId } = repoReviewParamSchema.parse(req.params);
  const body = generatePatchRequestSchema.parse(req.body);
  const patch = await generateOwnedReviewPatch(userId, id, reviewId, body);

  const responseBody: ApiSuccessResponse<{ patch: ProposedPatchItem }> = {
    status: "success",
    data: { patch },
    timestamp: new Date().toISOString(),
  };

  res.status(201).json(responseBody);
}

export async function getPatchDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, patchId } = repoPatchParamSchema.parse(req.params);
  const patch = await getOwnedPatchDetail(userId, id, patchId);

  const responseBody: ApiSuccessResponse<{ patch: ProposedPatchItem }> = {
    status: "success",
    data: { patch },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function validatePatchHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, patchId } = repoPatchParamSchema.parse(req.params);
  const patch = await validateOwnedPatch(userId, id, patchId);

  const responseBody: ApiSuccessResponse<{ patch: ProposedPatchItem }> = {
    status: "success",
    data: { patch },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function runChangeImpactHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const body = changeImpactRequestSchema.parse(req.body);
  const data = await runOwnedChangeImpactAnalysis(userId, id, body);

  const responseBody: ApiSuccessResponse<ChangeImpactAnalysisPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
