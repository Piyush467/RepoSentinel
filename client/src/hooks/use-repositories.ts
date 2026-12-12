"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  GithubImportInput,
  IngestionStatus,
  RepositoryFilesQuery,
} from "@reposentinel/shared";
import {
  deleteRepository,
  fetchRepositories,
  fetchRepositoryDetail,
  fetchRepositoryFiles,
  importGithubRepository,
  retryRepositoryIngestion,
  uploadRepositoryZip,
} from "@/lib/api-client";

export const REPOSITORIES_QUERY_KEY = ["repositories"] as const;

export function isActiveIngestionStatus(status: IngestionStatus): boolean {
  return (
    status === "PENDING" ||
    status === "DOWNLOADING" ||
    status === "EXTRACTING" ||
    status === "INDEXING_FILES"
  );
}

export function useRepositoriesQuery() {
  return useQuery({
    queryKey: REPOSITORIES_QUERY_KEY,
    queryFn: ({ signal }) => fetchRepositories(signal),
    refetchInterval: (query) => {
      const repos = query.state.data;
      if (!repos) return false;
      return repos.some((repo) => isActiveIngestionStatus(repo.status)) ? 2500 : false;
    },
  });
}

export function useRepositoryDetailQuery(repositoryId: string) {
  return useQuery({
    queryKey: [...REPOSITORIES_QUERY_KEY, "detail", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryDetail(repositoryId, signal),
    enabled: Boolean(repositoryId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status && isActiveIngestionStatus(status) ? 2000 : false;
    },
  });
}

export function useRepositoryFilesQuery(
  repositoryId: string,
  query: Partial<RepositoryFilesQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...REPOSITORIES_QUERY_KEY, "files", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositoryFiles(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useImportGithubMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: GithubImportInput) => importGithubRepository(payload),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
      queryClient.setQueryData([...REPOSITORIES_QUERY_KEY, "detail", created.id], created);
    },
  });
}

export function useUploadZipMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: {
      file: File;
      name?: string;
      description?: string;
      onProgress?: (percent: number) => void;
    }) => uploadRepositoryZip(params),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
      queryClient.setQueryData([...REPOSITORIES_QUERY_KEY, "detail", created.id], created);
    },
  });
}

export function useRetryRepositoryMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => retryRepositoryIngestion(repositoryId),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
      queryClient.setQueryData([...REPOSITORIES_QUERY_KEY, "detail", repositoryId], updated);
    },
  });
}

export function useDeleteRepositoryMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (repositoryId: string) => deleteRepository(repositoryId),
    onSuccess: (_data, repositoryId) => {
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
      queryClient.removeQueries({
        queryKey: [...REPOSITORIES_QUERY_KEY, "detail", repositoryId],
      });
      queryClient.removeQueries({
        queryKey: [...REPOSITORIES_QUERY_KEY, "files", repositoryId],
      });
    },
  });
}
