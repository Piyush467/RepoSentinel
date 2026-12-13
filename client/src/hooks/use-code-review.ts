"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ChangeImpactInput,
  CodeReviewStatus,
  CreateCodeReviewInput,
  GeneratePatchInput,
  ListCodeReviewsQuery,
  ReviewFindingsQuery,
  ReviewFindingStatus,
} from "@reposentinel/shared";
import {
  cancelCodeReview,
  createRepositoryCodeReview,
  fetchCodeReviewDetail,
  fetchProposedPatchDetail,
  fetchRepositoryCodeReviews,
  fetchReviewFindings,
  generateReviewPatch,
  runRepositoryChangeImpactAnalysis,
  updateReviewFindingStatus,
  validateProposedPatch,
} from "@/lib/api-client";

export const CODE_REVIEW_QUERY_KEY = ["code-review"] as const;

export function isActiveCodeReviewStatus(status?: CodeReviewStatus | null): boolean {
  return status === "QUEUED" || status === "RUNNING";
}

export function useCodeReviewsListQuery(
  repositoryId: string,
  query: Partial<ListCodeReviewsQuery> = { page: 1, limit: 20 },
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_REVIEW_QUERY_KEY, "list", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositoryCodeReviews(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
    refetchInterval: (q) => {
      const hasActive = q.state.data?.items.some((item) => isActiveCodeReviewStatus(item.status));
      return hasActive ? 2000 : false;
    },
  });
}

export function useCodeReviewDetailQuery(
  repositoryId: string,
  reviewId: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_REVIEW_QUERY_KEY, "detail", repositoryId, reviewId],
    queryFn: ({ signal }) => fetchCodeReviewDetail(repositoryId, reviewId!, signal),
    enabled: Boolean(repositoryId) && Boolean(reviewId) && enabled,
    refetchInterval: (q) => {
      const status = q.state.data?.review.status;
      return isActiveCodeReviewStatus(status) ? 2000 : false;
    },
  });
}

export function useReviewFindingsQuery(
  repositoryId: string,
  reviewId: string | null,
  query: Partial<ReviewFindingsQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_REVIEW_QUERY_KEY, "findings", repositoryId, reviewId, query],
    queryFn: ({ signal }) => fetchReviewFindings(repositoryId, reviewId!, query, signal),
    enabled: Boolean(repositoryId) && Boolean(reviewId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useProposedPatchDetailQuery(
  repositoryId: string,
  patchId: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_REVIEW_QUERY_KEY, "patch", repositoryId, patchId],
    queryFn: ({ signal }) => fetchProposedPatchDetail(repositoryId, patchId!, signal),
    enabled: Boolean(repositoryId) && Boolean(patchId) && enabled,
  });
}

export function useChangeImpactAnalysisQuery(
  repositoryId: string,
  input: ChangeImpactInput | null,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_REVIEW_QUERY_KEY, "impact", repositoryId, input],
    queryFn: ({ signal }) => runRepositoryChangeImpactAnalysis(repositoryId, input!, signal),
    enabled: Boolean(repositoryId) && Boolean(input?.fileId || input?.symbolId) && enabled,
  });
}

export function useCreateCodeReviewMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: Partial<CreateCodeReviewInput>) =>
      createRepositoryCodeReview(repositoryId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "list", repositoryId],
      });
    },
  });
}

export function useCancelCodeReviewMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (reviewId: string) => cancelCodeReview(repositoryId, reviewId),
    onSuccess: (_data, reviewId) => {
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "list", repositoryId],
      });
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "detail", repositoryId, reviewId],
      });
    },
  });
}

export function useUpdateReviewFindingStatusMutation(repositoryId: string, reviewId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: { findingId: string; status: ReviewFindingStatus }) =>
      updateReviewFindingStatus(repositoryId, reviewId, params.findingId, params.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "detail", repositoryId, reviewId],
      });
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "findings", repositoryId, reviewId],
      });
    },
  });
}

export function useGeneratePatchMutation(repositoryId: string, reviewId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: GeneratePatchInput) => generateReviewPatch(repositoryId, reviewId, input),
    onSuccess: (patch) => {
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "detail", repositoryId, reviewId],
      });
      queryClient.setQueryData([...CODE_REVIEW_QUERY_KEY, "patch", repositoryId, patch.id], patch);
    },
  });
}

export function useValidatePatchMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (patchId: string) => validateProposedPatch(repositoryId, patchId),
    onSuccess: (patch) => {
      queryClient.setQueryData([...CODE_REVIEW_QUERY_KEY, "patch", repositoryId, patch.id], patch);
      void queryClient.invalidateQueries({
        queryKey: [...CODE_REVIEW_QUERY_KEY, "detail", repositoryId, patch.reviewId],
      });
    },
  });
}
