"use client";

import * as React from "react";
import Link from "next/link";
import type { AnalyticsInterval } from "@reposentinel/shared";
import { ArrowLeft, Code2, GitPullRequest, Layers, Sparkles, Wrench } from "lucide-react";
import { BarDistributionChart, TrendTimelineChart } from "@/components/charts/analytics-charts";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import {
  useCodeReviewAnalyticsSummaryQuery,
  useCodeReviewAnalyticsTrendsQuery,
} from "@/hooks/use-analytics";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

export function CodeReviewAnalyticsDashboard() {
  const reposQuery = useRepositoriesQuery();
  const repositories = React.useMemo(() => reposQuery.data ?? [], [reposQuery.data]);

  const [repositoryId, setRepositoryId] = React.useState("");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [interval, setInterval] = React.useState<AnalyticsInterval>("day");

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
  const summaryQuery = useCodeReviewAnalyticsSummaryQuery(filterParams, !dateOrderError);
  const trendsQuery = useCodeReviewAnalyticsTrendsQuery(filterParams, !dateOrderError);

  if (summaryQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Aggregating AI code review sessions, findings, recommendations, and patch outcomes..." />
      </div>
    );
  }

  if (summaryQuery.error || !summaryQuery.data) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorState
          title="AI Code Review Analytics unavailable"
          description={
            summaryQuery.error instanceof ApiClientError
              ? summaryQuery.error.message
              : "Could not load code review analytics."
          }
          onRetry={() => void summaryQuery.refetch()}
        />
      </div>
    );
  }

  const summary = summaryQuery.data;
  const trends = trendsQuery.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="ghost" className="-ml-2 h-8">
              <Link href="/code-review">
                <ArrowLeft className="h-3.5 w-3.5" />
                Code Review Workspace
              </Link>
            </Button>
            <Badge variant="cyan" className="font-mono text-[10px]">
              PART 10 · AI REVIEW ANALYTICS
            </Badge>
          </div>
          <h1 className="mt-1 text-xl font-semibold text-foreground">AI Code Review Analytics</h1>
          <p className="text-xs text-muted-foreground">
            Separates review sessions, historical findings, unique active findings in latest
            completed reviews, refactoring recommendations, and safe patches.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="cr-repo-filter">
              Repository
            </label>
            <select
              id="cr-repo-filter"
              value={repositoryId}
              onChange={(e) => setRepositoryId(e.target.value)}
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
            <label className="font-mono text-xs text-muted-foreground" htmlFor="cr-from">
              From Date
            </label>
            <Input
              id="cr-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="cr-to">
              To Date
            </label>
            <Input
              id="cr-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <label className="font-mono text-xs text-muted-foreground" htmlFor="cr-interval">
              Trend Interval
            </label>
            <select
              id="cr-interval"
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

      {/* Top KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Review Sessions</span>
              <GitPullRequest className="h-3.5 w-3.5 text-cyan-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold">{summary.sessions.total}</div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {summary.sessions.completed} done · {summary.sessions.failed} failed ·{" "}
              {summary.sessions.cancelled} cancelled
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Latest Active Findings</span>
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold">
              {summary.uniqueCurrentFindings.open}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                open / {summary.uniqueCurrentFindings.total} latest
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {summary.historicalFindingsCount} historical rows across all runs
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Refactoring Ideas</span>
              <Wrench className="h-3.5 w-3.5 text-emerald-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold">{summary.recommendations.total}</div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              Actionable refactoring recommendations
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Proposed Patches</span>
              <Code2 className="h-3.5 w-3.5 text-cyan-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold">{summary.patches.total}</div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {summary.patches.appliedCount} applied (proposal-only safeguard)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BarDistributionChart
          title="Latest Review Findings by Severity"
          data={summary.uniqueCurrentFindings.bySeverity.map((s) => ({
            label: s.severity,
            value: s.count,
            tone: s.severity === "CRITICAL" || s.severity === "HIGH" ? "red" : "amber",
          }))}
        />
        <BarDistributionChart
          title="Latest Review Findings by Category"
          data={summary.uniqueCurrentFindings.byCategory.map((c) => ({
            label: c.category,
            value: c.count,
            tone: "cyan",
          }))}
        />
        <BarDistributionChart
          title="Finding Triage Status (Open / Accepted / Dismissed / Resolved)"
          data={summary.uniqueCurrentFindings.byStatus.map((s) => ({
            label: s.status,
            value: s.count,
            tone:
              s.status === "OPEN"
                ? "amber"
                : s.status === "RESOLVED" || s.status === "ACCEPTED"
                  ? "emerald"
                  : "slate",
          }))}
        />
        <BarDistributionChart
          title="Proposed Patch Validation Outcomes"
          data={summary.patches.byValidationStatus.map((p) => ({
            label: p.status,
            value: p.count,
            tone: p.status === "VALID" ? "emerald" : p.status === "STALE" ? "amber" : "red",
          }))}
        />
        <TrendTimelineChart
          title="Review Activity Over Time"
          subtitle={trends?.limitationNotice}
          primaryLabel="Sessions Started"
          secondaryLabel="Findings Reported"
          points={(trends?.buckets ?? []).map((b) => ({
            label: b.periodStart,
            primary: b.sessionsStarted,
            secondary: b.findingsReported,
          }))}
        />
        <BarDistributionChart
          title="Repository Review Comparison"
          data={summary.repositoryComparison.map((r) => ({
            label: r.repositoryName,
            value: r.sessionsCount,
            sublabel: `${r.latestOpenFindings} open, ${r.patchesCount} patches`,
            tone: "emerald",
          }))}
        />
      </div>

      {/* Recent Review Sessions Navigation */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Layers className="h-4 w-4 text-cyan-400" />
            Recent Review Sessions
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {summary.recentReviews.length === 0 ? (
            <p className="py-4 text-muted-foreground">
              No AI code review sessions found in this filter range.
            </p>
          ) : (
            summary.recentReviews.map((rev) => (
              <Link
                key={rev.id}
                href={`/repositories/${rev.repositoryId}/code-review`}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/80 bg-background/50 p-3 hover:bg-secondary/30"
              >
                <div>
                  <span className="font-mono font-semibold text-cyan-300">
                    {rev.repositoryName}
                  </span>{" "}
                  <span className="font-mono text-muted-foreground">({rev.scope})</span>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {rev.findingsCount} findings · {rev.recommendationsCount} recommendations ·{" "}
                    {formatRelativeDate(rev.createdAt)}
                  </div>
                </div>
                <Badge variant={rev.status === "COMPLETED" ? "default" : "secondary"}>
                  {rev.status}
                </Badge>
              </Link>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
