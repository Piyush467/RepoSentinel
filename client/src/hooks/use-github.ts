"use client";

import type { GitHubAutomationPolicy } from "@reposentinel/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelRepositoryPrAnalysis,
  completeGitHubOAuthCallback,
  connectRepositoryToGitHub,
  disconnectGitHubAccount,
  disconnectRepositoryGitHub,
  fetchAccessibleGitHubRepositories,
  fetchGitHubOverview,
  fetchRepositoryGitHubLink,
  fetchRepositoryPrPublishPreview,
  fetchRepositoryPullRequestDetail,
  fetchRepositoryPullRequests,
  publishRepositoryPrAnalysis,
  startGitHubOAuth,
  syncRepositoryGitHubMetadata,
  triggerRepositoryPullRequestAnalysis,
  updateRepositoryGitHubAutomation,
} from "@/lib/api-client";

export function useGitHubOverviewQuery() {
  return useQuery({
    queryKey: ["github-overview"],
    queryFn: ({ signal }) => fetchGitHubOverview(signal),
    staleTime: 20_000,
  });
}

export function useAccessibleGitHubReposQuery(enabled: boolean, page = 1) {
  return useQuery({
    queryKey: ["github-accessible-repos", page],
    queryFn: ({ signal }) => fetchAccessibleGitHubRepositories(page, 25, signal),
    enabled,
    staleTime: 30_000,
  });
}

export function useStartGitHubOAuthMutation() {
  return useMutation({
    mutationFn: (redirectPath?: string) => startGitHubOAuth(redirectPath),
  });
}

export function useCompleteGitHubOAuthMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; state: string }) => completeGitHubOAuthCallback(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["github-overview"] });
      await queryClient.invalidateQueries({ queryKey: ["github-accessible-repos"] });
    },
  });
}

export function useDisconnectGitHubMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => disconnectGitHubAccount(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["github-overview"] });
      await queryClient.invalidateQueries({ queryKey: ["github-accessible-repos"] });
      await queryClient.invalidateQueries({ queryKey: ["repo-github-link"] });
    },
  });
}

export function useRepoGitHubLinkQuery(repositoryId: string) {
  return useQuery({
    queryKey: ["repo-github-link", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryGitHubLink(repositoryId, signal),
    enabled: Boolean(repositoryId),
  });
}

export function useConnectRepoGitHubMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { githubOwner: string; githubRepo: string; installationId?: number }) =>
      connectRepositoryToGitHub(repositoryId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["repo-github-link", repositoryId] });
      await queryClient.invalidateQueries({ queryKey: ["repository", repositoryId] });
    },
  });
}

export function useSyncRepoGitHubMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reingest?: boolean) =>
      syncRepositoryGitHubMetadata(repositoryId, Boolean(reingest)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["repo-github-link", repositoryId] });
      await queryClient.invalidateQueries({ queryKey: ["repository", repositoryId] });
    },
  });
}

export function useUpdateRepoGitHubAutomationMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<GitHubAutomationPolicy>) =>
      updateRepositoryGitHubAutomation(repositoryId, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["repo-github-link", repositoryId] });
    },
  });
}

export function useDisconnectRepoGitHubMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => disconnectRepositoryGitHub(repositoryId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["repo-github-link", repositoryId] });
      await queryClient.invalidateQueries({ queryKey: ["repo-pull-requests", repositoryId] });
    },
  });
}

export function useRepoPullRequestsQuery(
  repositoryId: string,
  options: { state?: "open" | "closed" | "all"; enabled?: boolean } = {},
) {
  const state = options.state ?? "open";
  return useQuery({
    queryKey: ["repo-pull-requests", repositoryId, state],
    queryFn: ({ signal }) => fetchRepositoryPullRequests(repositoryId, { state }, signal),
    enabled: Boolean(repositoryId) && (options.enabled ?? true),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const hasActive = items.some(
        (pr) => pr.latestAnalysis?.status === "QUEUED" || pr.latestAnalysis?.status === "RUNNING",
      );
      return hasActive ? 3000 : false;
    },
  });
}

export function useRepoPullRequestDetailQuery(repositoryId: string, prNumber: number | null) {
  return useQuery({
    queryKey: ["repo-pr-detail", repositoryId, prNumber],
    queryFn: ({ signal }) =>
      fetchRepositoryPullRequestDetail(repositoryId, prNumber!, false, signal),
    enabled: Boolean(repositoryId) && prNumber !== null,
    refetchInterval: (query) => {
      const analyses = query.state.data?.analyses ?? [];
      const hasActive = analyses.some((a) => a.status === "QUEUED" || a.status === "RUNNING");
      return hasActive ? 2500 : false;
    },
  });
}

export function useTriggerRepoPrAnalysisMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (prNumber: number) => triggerRepositoryPullRequestAnalysis(repositoryId, prNumber),
    onSuccess: async (_data, prNumber) => {
      await queryClient.invalidateQueries({ queryKey: ["repo-pull-requests", repositoryId] });
      await queryClient.invalidateQueries({ queryKey: ["repo-pr-detail", repositoryId, prNumber] });
    },
  });
}

export function useCancelRepoPrAnalysisMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { prNumber: number; analysisId: string }) =>
      cancelRepositoryPrAnalysis(repositoryId, input.prNumber, input.analysisId),
    onSuccess: async (_data, vars) => {
      await queryClient.invalidateQueries({
        queryKey: ["repo-pr-detail", repositoryId, vars.prNumber],
      });
      await queryClient.invalidateQueries({ queryKey: ["repo-pull-requests", repositoryId] });
    },
  });
}

export function usePreviewRepoPrPublishMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { prNumber: number; analysisId: string }) =>
      fetchRepositoryPrPublishPreview(repositoryId, input.prNumber, input.analysisId),
    onSuccess: async (_data, vars) => {
      await queryClient.invalidateQueries({
        queryKey: ["repo-pr-detail", repositoryId, vars.prNumber],
      });
    },
  });
}

export function usePublishRepoPrAnalysisMutation(repositoryId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { prNumber: number; analysisId: string; selectedFindingIds?: string[] }) =>
      publishRepositoryPrAnalysis(
        repositoryId,
        input.prNumber,
        input.analysisId,
        input.selectedFindingIds,
      ),
    onSuccess: async (_data, vars) => {
      await queryClient.invalidateQueries({
        queryKey: ["repo-pr-detail", repositoryId, vars.prNumber],
      });
      await queryClient.invalidateQueries({ queryKey: ["repo-pull-requests", repositoryId] });
    },
  });
}
