"use client";

import * as React from "react";
import Link from "next/link";
import type {
  AnalyticsInterval,
  FindingCategory,
  FindingSeverity,
  FindingStatus,
} from "@reposentinel/shared";
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  PackageOpen,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { BarDistributionChart, TrendTimelineChart } from "@/components/charts/analytics-charts";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import {
  useSecurityAnalyticsFindingsQuery,
  useSecurityAnalyticsSummaryQuery,
  useSecurityAnalyticsTrendsQuery,
} from "@/hooks/use-analytics";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

export function SecurityAnalyticsDashboard() {
  const reposQuery = useRepositoriesQuery();
  const repositories = React.useMemo(() => reposQuery.data ?? [], [reposQuery.data]);

  const [repositoryId, setRepositoryId] = React.useState("");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [interval, setInterval] = React.useState<AnalyticsInterval>("day");

  const [severityFilter, setSeverityFilter] = React.useState<FindingSeverity | "">("");
  const [categoryFilter, setCategoryFilter] = React.useState<FindingCategory | "">("");
  const [statusFilter, setStatusFilter] = React.useState<FindingStatus | "">("");
  const [searchInput, setSearchInput] = React.useState("");
  const [sortBy, setSortBy] = React.useState<"createdAt" | "updatedAt" | "severity" | "title">(
    "createdAt",
  );
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("desc");
  const [page, setPage] = React.useState(1);

  const filterParams = React.useMemo(
    () => ({
      repositoryId: repositoryId || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
      interval,
    }),
    [repositoryId, fromDate, toDate, interval],
  );

  const dateOrderError = Boolean(fromDate && toDate && fromDate > toDate);

  const summaryQuery = useSecurityAnalyticsSummaryQuery(filterParams, !dateOrderError);
  const trendsQuery = useSecurityAnalyticsTrendsQuery(filterParams, !dateOrderError);
  const findingsQuery = useSecurityAnalyticsFindingsQuery(
    {
      ...filterParams,
      severity: severityFilter || undefined,
      category: categoryFilter || undefined,
      status: statusFilter || undefined,
      search: searchInput.trim() || undefined,
      sortBy,
      sortOrder,
      page,
      limit: 15,
    },
    !dateOrderError,
  );

  if (summaryQuery.isLoading) {
    return <LoadingState label="Aggregating static security, secret, and CVE posture..." />;
  }

  if (summaryQuery.error) {
    return (
      <ErrorState
        title="Security analytics unavailable"
        description={
          summaryQuery.error instanceof ApiClientError
            ? summaryQuery.error.message
            : "Could not load security analytics."
        }
        onRetry={() => void summaryQuery.refetch()}
      />
    );
  }

  const summary = summaryQuery.data;
  const trends = trendsQuery.data;
  const findingsPage = findingsQuery.data;

  return (
    <div className="space-y-6">
      {/* Filter Controls */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Security Analytics Scope &amp; Date Window</CardTitle>
          <CardDescription className="text-xs">
            Tracks deduplicated static ScanFinding records (Semgrep, secret scanner, OSV CVEs,
            quality AST), separate from AI code review findings.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="sec-repo-filter">
              Repository
            </label>
            <select
              id="sec-repo-filter"
              value={repositoryId}
              onChange={(e) => {
                setRepositoryId(e.target.value);
                setPage(1);
              }}
              className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs"
            >
              <option value="">All Owned Repositories</option>
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="sec-from-date">
              From Date
            </label>
            <Input
              id="sec-from-date"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="sec-to-date">
              To Date
            </label>
            <Input
              id="sec-to-date"
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="sec-interval">
              Trend Interval
            </label>
            <select
              id="sec-interval"
              value={interval}
              onChange={(e) => setInterval(e.target.value as AnalyticsInterval)}
              className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs"
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {dateOrderError && (
        <ErrorState
          title="Invalid date filter"
          description="'From Date' must be on or before 'To Date'."
        />
      )}

      {summary && (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Total / Open / Resolved</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-lg font-bold">
                {summary.kpis.totalFindings}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  ({summary.kpis.openFindings} open · {summary.kpis.resolvedFindings} res)
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="flex items-center justify-between text-xs">
                  <span>Critical / High</span>
                  <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
                </CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-lg font-bold text-red-400">
                {summary.kpis.criticalFindings} / {summary.kpis.highFindings}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="flex items-center justify-between text-xs">
                  <span>Medium / Low</span>
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                </CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-lg font-bold text-amber-300">
                {summary.kpis.mediumFindings} / {summary.kpis.lowFindings}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="flex items-center justify-between text-xs">
                  <span>Dependency CVEs</span>
                  <PackageOpen className="h-3.5 w-3.5 text-cyan-400" />
                </CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-lg font-bold">
                {summary.kpis.dependencyVulnerabilities}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="flex items-center justify-between text-xs">
                  <span>Secrets Detected</span>
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                </CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-lg font-bold">
                {summary.kpis.secretFindings}
              </CardContent>
            </Card>
          </div>

          {/* 6 Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="1. Findings by Severity"
              data={summary.bySeverity.map((s) => ({
                label: s.severity,
                value: s.count,
                tone:
                  s.severity === "CRITICAL" || s.severity === "HIGH"
                    ? "red"
                    : s.severity === "MEDIUM"
                      ? "amber"
                      : "cyan",
              }))}
            />
            <BarDistributionChart
              title="2. Findings by Category"
              data={summary.byCategory.map((c) => ({
                label: c.category,
                value: c.count,
                tone:
                  c.category === "SECRET"
                    ? "red"
                    : c.category === "DEPENDENCY_VULNERABILITY"
                      ? "amber"
                      : "cyan",
              }))}
            />
            <BarDistributionChart
              title="3. Open vs Resolved Status Breakdown"
              data={summary.byStatus.map((s) => ({
                label: s.status,
                value: s.count,
                tone: s.status === "OPEN" || s.status === "CONFIRMED" ? "amber" : "emerald",
              }))}
            />
            <TrendTimelineChart
              title="4. Vulnerability & Finding Detection Trends"
              subtitle={trends?.limitationNotice}
              primaryLabel="Detected Findings"
              secondaryLabel="Critical/High"
              points={(trends?.buckets ?? []).map((b) => ({
                label: b.periodStart,
                primary: b.detectedCount,
                secondary: b.criticalHighDetected,
              }))}
            />
            <BarDistributionChart
              title="5. Repository Security Risk Comparison (Total / Open)"
              data={summary.repositoryComparison.map((r) => ({
                label: r.repositoryName,
                value: r.totalFindings,
                sublabel: `${r.openFindings} open`,
                tone: r.criticalHighCount > 0 ? "red" : "cyan",
              }))}
            />
            <BarDistributionChart
              title="6. Dependency Vulnerability Severity Distribution"
              data={summary.dependencyVulnerabilityDistribution.map((d) => ({
                label: d.severity,
                value: d.count,
                tone: d.severity === "CRITICAL" || d.severity === "HIGH" ? "red" : "amber",
              }))}
            />
          </div>
        </>
      )}

      {/* Cross-Repo Security Findings Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Persisted Security Findings Table</CardTitle>
          <CardDescription className="text-xs">
            Filter, sort, and jump directly to repository scanner triage.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search title, rule, path..."
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setPage(1);
                }}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <select
              aria-label="Filter findings by severity"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value as FindingSeverity | "");
                setPage(1);
              }}
              className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
            >
              <option value="">All Severities</option>
              {(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter findings by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as FindingCategory | "");
                setPage(1);
              }}
              className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
            >
              <option value="">All Categories</option>
              {(["SECURITY", "SECRET", "DEPENDENCY_VULNERABILITY", "CODE_QUALITY"] as const).map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ),
              )}
            </select>
            <select
              aria-label="Filter findings by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as FindingStatus | "");
                setPage(1);
              }}
              className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
            >
              <option value="">All Statuses</option>
              {(["OPEN", "CONFIRMED", "FIXED", "IGNORED"] as const).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort findings"
              value={`${sortBy}:${sortOrder}`}
              onChange={(e) => {
                const [by, order] = e.target.value.split(":") as [
                  "createdAt" | "updatedAt" | "severity" | "title",
                  "asc" | "desc",
                ];
                setSortBy(by);
                setSortOrder(order);
                setPage(1);
              }}
              className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
            >
              <option value="createdAt:desc">Newest Detected</option>
              <option value="updatedAt:desc">Recently Updated</option>
              <option value="severity:asc">Severity (Critical First)</option>
              <option value="title:asc">Title (A–Z)</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 font-mono text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Severity</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Repository</th>
                  <th className="px-3 py-2">Finding &amp; File Path</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Detected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {!findingsPage || findingsPage.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No static security findings match the current filters.
                    </td>
                  </tr>
                ) : (
                  findingsPage.items.map((row) => (
                    <tr key={row.id} className="hover:bg-secondary/20">
                      <td className="px-3 py-2 font-mono">
                        <Badge
                          variant={
                            row.severity === "CRITICAL" || row.severity === "HIGH"
                              ? "destructive"
                              : row.severity === "MEDIUM"
                                ? "warning"
                                : "cyan"
                          }
                        >
                          {row.severity}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">{row.category}</td>
                      <td className="px-3 py-2 font-mono">
                        <Link
                          href={`/repositories/${row.repositoryId}`}
                          className="text-cyan-300 hover:underline"
                        >
                          {row.repositoryName}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{row.title}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {row.relativePath}:L{row.startLine} · {row.ruleId}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">{row.status}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {formatRelativeDate(row.firstDetectedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {findingsPage && findingsPage.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-mono">
                Page {findingsPage.pagination.page} of {findingsPage.pagination.totalPages} (
                {findingsPage.pagination.totalItems} items)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={page >= findingsPage.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
