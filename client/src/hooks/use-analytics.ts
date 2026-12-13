"use client";

import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import type {
  AnalyticsFilterQuery,
  GenerateReportInput,
  SecurityAnalyticsFindingsQuery,
} from "@reposentinel/shared";
import {
  downloadGeneratedReport,
  fetchCodeReviewAnalyticsSummary,
  fetchCodeReviewAnalyticsTrends,
  fetchGlobalAnalyticsActivity,
  fetchGlobalAnalyticsOverview,
  fetchRepositoryAnalytics,
  fetchRepositoryAnalyticsHistory,
  fetchRepositoryHealthList,
  fetchSecurityAnalyticsFindings,
  fetchSecurityAnalyticsSummary,
  fetchSecurityAnalyticsTrends,
} from "@/lib/api-client";

export const ANALYTICS_QUERY_KEY = ["analytics"] as const;

export function useGlobalOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "overview"],
    queryFn: ({ signal }) => fetchGlobalAnalyticsOverview(signal),
    enabled,
  });
}

export function useRepositoryHealthListQuery(enabled = true) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "repository-health"],
    queryFn: ({ signal }) => fetchRepositoryHealthList(signal),
    enabled,
  });
}

export function useGlobalActivityQuery(limit = 20, enabled = true) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "activity", limit],
    queryFn: ({ signal }) => fetchGlobalAnalyticsActivity(limit, signal),
    enabled,
  });
}

export function useRepositoryAnalyticsQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "repo", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryAnalytics(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useRepositoryAnalyticsHistoryQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "repo-history", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryAnalyticsHistory(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useSecurityAnalyticsSummaryQuery(
  filter: Partial<AnalyticsFilterQuery> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "security-summary", filter],
    queryFn: ({ signal }) => fetchSecurityAnalyticsSummary(filter, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useSecurityAnalyticsTrendsQuery(
  filter: Partial<AnalyticsFilterQuery> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "security-trends", filter],
    queryFn: ({ signal }) => fetchSecurityAnalyticsTrends(filter, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useSecurityAnalyticsFindingsQuery(
  query: Partial<SecurityAnalyticsFindingsQuery> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "security-findings", query],
    queryFn: ({ signal }) => fetchSecurityAnalyticsFindings(query, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useCodeReviewAnalyticsSummaryQuery(
  filter: Partial<AnalyticsFilterQuery> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "code-review-summary", filter],
    queryFn: ({ signal }) => fetchCodeReviewAnalyticsSummary(filter, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useCodeReviewAnalyticsTrendsQuery(
  filter: Partial<AnalyticsFilterQuery> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...ANALYTICS_QUERY_KEY, "code-review-trends", filter],
    queryFn: ({ signal }) => fetchCodeReviewAnalyticsTrends(filter, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useGenerateReportMutation() {
  return useMutation({
    mutationFn: async (input: GenerateReportInput) => {
      const { blob, filename } = await downloadGeneratedReport(input);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return filename;
    },
  });
}
