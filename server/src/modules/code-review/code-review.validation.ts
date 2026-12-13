import {
  changeImpactRequestSchema,
  createCodeReviewRequestSchema,
  generatePatchRequestSchema,
  listCodeReviewsQuerySchema,
  reviewFindingsQuerySchema,
  reviewRecommendationsQuerySchema,
  updateReviewFindingStatusRequestSchema,
} from "@reposentinel/shared";
import { z } from "zod";

export const repoParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
});

export const repoReviewParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
  reviewId: z.string().cuid("Invalid code review identifier"),
});

export const repoFindingParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
  reviewId: z.string().cuid("Invalid code review identifier"),
  findingId: z.string().cuid("Invalid review finding identifier"),
});

export const repoPatchParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
  patchId: z.string().cuid("Invalid patch identifier"),
});

export {
  changeImpactRequestSchema,
  createCodeReviewRequestSchema,
  generatePatchRequestSchema,
  listCodeReviewsQuerySchema,
  reviewFindingsQuerySchema,
  reviewRecommendationsQuerySchema,
  updateReviewFindingStatusRequestSchema,
};
