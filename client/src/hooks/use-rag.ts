"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChunksQuery, IndexingRunStatus, RagSearchRequestInput } from "@reposentinel/shared";
import {
  fetchRepositoryChunks,
  fetchRepositoryIndexingOverview,
  fetchRepositoryRagHealth,
  searchRepositoryCode,
  triggerRepositoryIndexing,
} from "@/lib/api-client";
import { REPOSITORIES_QUERY_KEY } from "./use-repositories";

export const RAG_QUERY_KEY = ["rag"] as const;

export function isActiveIndexingRunStatus(status?: IndexingRunStatus | null): boolean {
  return (
    status === "PENDING" ||
    status === "CHUNKING" ||
    status === "EMBEDDING" ||
    status === "UPSERTING_VECTORS" ||
    status === "CLEANING_STALE"
  );
}

export function useRepositoryIndexingOverviewQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...RAG_QUERY_KEY, "overview", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryIndexingOverview(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.latestRun?.status;
      return isActiveIndexingRunStatus(status) ? 2000 : false;
    },
  });
}

export function useRepositoryRagHealthQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...RAG_QUERY_KEY, "health", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryRagHealth(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useRepositoryChunksQuery(
  repositoryId: string,
  query: Partial<ChunksQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...RAG_QUERY_KEY, "chunks", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositoryChunks(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useTriggerRepositoryIndexingMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => triggerRepositoryIndexing(repositoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...RAG_QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
    },
  });
}

export function useRepositorySearchMutation(repositoryId: string) {
  return useMutation({
    mutationFn: (payload: RagSearchRequestInput) => searchRepositoryCode(repositoryId, payload),
  });
}
