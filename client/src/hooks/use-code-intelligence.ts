"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CodeDependenciesQuery,
  CodeIntelligenceStatus,
  CodeSymbolsQuery,
} from "@reposentinel/shared";
import {
  fetchCodeIntelligenceSummary,
  fetchFileCodeIntelligence,
  fetchRepositoryCircularDependencies,
  fetchRepositoryDependencies,
  fetchRepositoryDependencyGraph,
  fetchRepositoryFileImpact,
  fetchRepositorySymbols,
  triggerCodeIntelligenceAnalysis,
} from "@/lib/api-client";
import { REPOSITORIES_QUERY_KEY } from "./use-repositories";

export const CODE_INTEL_QUERY_KEY = ["code-intelligence"] as const;

export function isActiveCodeIntelligenceStatus(status?: CodeIntelligenceStatus | null): boolean {
  return (
    status === "PENDING" ||
    status === "DISCOVERING_FILES" ||
    status === "PARSING" ||
    status === "RESOLVING_DEPENDENCIES" ||
    status === "BUILDING_GRAPH"
  );
}

export function useCodeIntelligenceSummaryQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "summary", repositoryId],
    queryFn: ({ signal }) => fetchCodeIntelligenceSummary(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.latestRun?.status;
      return isActiveCodeIntelligenceStatus(status) ? 2000 : false;
    },
  });
}

export function useTriggerCodeIntelligenceMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => triggerCodeIntelligenceAnalysis(repositoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...CODE_INTEL_QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
    },
  });
}

export function useRepositorySymbolsQuery(
  repositoryId: string,
  query: Partial<CodeSymbolsQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "symbols", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositorySymbols(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useRepositoryDependenciesQuery(
  repositoryId: string,
  query: Partial<CodeDependenciesQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "dependencies", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositoryDependencies(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useRepositoryDependencyGraphQuery(
  repositoryId: string,
  maxNodes = 120,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "graph", repositoryId, maxNodes],
    queryFn: ({ signal }) => fetchRepositoryDependencyGraph(repositoryId, maxNodes, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useRepositoryCircularDependenciesQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "cycles", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryCircularDependencies(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useFileCodeIntelligenceQuery(
  repositoryId: string,
  fileId: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "file", repositoryId, fileId],
    queryFn: ({ signal }) => fetchFileCodeIntelligence(repositoryId, fileId!, signal),
    enabled: Boolean(repositoryId) && Boolean(fileId) && enabled,
  });
}

export function useFileImpactQuery(repositoryId: string, fileId: string | null, enabled = true) {
  return useQuery({
    queryKey: [...CODE_INTEL_QUERY_KEY, "impact", repositoryId, fileId],
    queryFn: ({ signal }) => fetchRepositoryFileImpact(repositoryId, fileId!, signal),
    enabled: Boolean(repositoryId) && Boolean(fileId) && enabled,
  });
}
