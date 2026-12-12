"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FindingsQuery, FindingStatus, SecurityScanStatus } from "@reposentinel/shared";
import {
  fetchRepositoryFindingDetail,
  fetchRepositoryFindings,
  fetchRepositoryQualitySummary,
  fetchRepositoryScans,
  fetchRepositorySecuritySummary,
  triggerRepositoryScan,
  updateRepositoryFindingStatus,
} from "@/lib/api-client";
import { REPOSITORIES_QUERY_KEY } from "./use-repositories";

export const SECURITY_QUERY_KEY = ["security-analysis"] as const;

export function isActiveSecurityScanStatus(status?: SecurityScanStatus | null): boolean {
  return (
    status === "PENDING" ||
    status === "RUNNING_SEMGREP" ||
    status === "SCANNING_SECRETS" ||
    status === "SCANNING_DEPENDENCIES" ||
    status === "COMPUTING_QUALITY"
  );
}

export function useSecuritySummaryQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...SECURITY_QUERY_KEY, "security-summary", repositoryId],
    queryFn: ({ signal }) => fetchRepositorySecuritySummary(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.latestScan?.status;
      return isActiveSecurityScanStatus(status) ? 2000 : false;
    },
  });
}

export function useQualitySummaryQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...SECURITY_QUERY_KEY, "quality-summary", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryQualitySummary(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
    refetchInterval: (query) => {
      const status = query.state.data?.latestScan?.status;
      return isActiveSecurityScanStatus(status) ? 2000 : false;
    },
  });
}

export function useRepositoryScansQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...SECURITY_QUERY_KEY, "scans", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryScans(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
    refetchInterval: (query) => {
      const latest = query.state.data?.[0]?.status;
      return isActiveSecurityScanStatus(latest) ? 2000 : false;
    },
  });
}

export function useRepositoryFindingsQuery(
  repositoryId: string,
  query: Partial<FindingsQuery>,
  enabled = true,
) {
  return useQuery({
    queryKey: [...SECURITY_QUERY_KEY, "findings", repositoryId, query],
    queryFn: ({ signal }) => fetchRepositoryFindings(repositoryId, query, signal),
    enabled: Boolean(repositoryId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useFindingDetailQuery(
  repositoryId: string,
  findingId: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: [...SECURITY_QUERY_KEY, "finding-detail", repositoryId, findingId],
    queryFn: ({ signal }) => fetchRepositoryFindingDetail(repositoryId, findingId!, signal),
    enabled: Boolean(repositoryId) && Boolean(findingId) && enabled,
  });
}

export function useTriggerSecurityScanMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => triggerRepositoryScan(repositoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...SECURITY_QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: REPOSITORIES_QUERY_KEY });
    },
  });
}

export function useUpdateFindingStatusMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: { findingId: string; status: FindingStatus }) =>
      updateRepositoryFindingStatus(repositoryId, params.findingId, params.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...SECURITY_QUERY_KEY] });
    },
  });
}
