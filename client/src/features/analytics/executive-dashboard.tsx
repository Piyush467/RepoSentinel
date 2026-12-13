"use client";

import * as React from "react";
import Link from "next/link";
import type { HealthBand } from "@reposentinel/shared";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  FileCode2,
  FileText,
  FolderGit2,
  GitPullRequest,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { BarDistributionChart } from "@/components/charts/analytics-charts";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import { useGlobalOverviewQuery } from "@/hooks/use-analytics";
import { ApiClientError } from "@/lib/api-client";

function HealthBandBadge({ band, score }: { band: HealthBand; score: number | null }) {
  if (band === "INSUFFICIENT_DATA" || score === null) {
    return <Badge variant="secondary">Not enough data</Badge>;
  }
  if (band === "HEALTHY") return <Badge variant="default">{score}/100 · Healthy</Badge>;
  if (band === "MODERATE") return <Badge variant="warning">{score}/100 · Moderate</Badge>;
  return <Badge variant="destructive">{score}/100 · Attention</Badge>;
}

export function ExecutiveDashboard() {
  const overviewQuery = useGlobalOverviewQuery();

  if (overviewQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Aggregating repository health, security posture, and review telemetry..." />
      </div>
    );
  }

  if (overviewQuery.error || !overviewQuery.data) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorState
          title="Executive dashboard unavailable"
          description={
            overviewQuery.error instanceof ApiClientError
              ? overviewQuery.error.message
              : "Could not load analytics overview."
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      </div>
    );
  }

  const {
    kpis,
    healthSummary,
    repositoriesRequiringAttention,
    recentSecurityFindings,
    recentCodeReviews,
    recentActivity,
    latestPipelineStatuses,
  } = overviewQuery.data;

  if (kpis.totalRepositories === 0) {
    return (
      <div className="mx-auto max-w-6xl space-y-5">
        <EmptyState
          icon={<FolderGit2 className="h-5 w-5" />}
          title="No repositories imported yet"
          description="Import a ZIP archive or public GitHub repository to unlock AST code intelligence, security scans, RAG indexing, AI code reviews, and executive analytics."
        />
        <div className="flex justify-center">
          <Button asChild>
            <Link href="/repositories">Import First Repository</Link>
          </Button>
        </div>
      </div>
    );
  }

  const healthDistributionData = [
    {
      label: "Healthy (80–100)",
      value: healthSummary.distribution.HEALTHY,
      tone: "emerald" as const,
    },
    {
      label: "Moderate (60–79)",
      value: healthSummary.distribution.MODERATE,
      tone: "amber" as const,
    },
    {
      label: "Needs Attention (<60)",
      value: healthSummary.distribution.ATTENTION,
      tone: "red" as const,
    },
    {
      label: "Not Enough Data",
      value: healthSummary.distribution.INSUFFICIENT_DATA,
      tone: "slate" as const,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="cyan" className="font-mono text-[10px]">
              PART 10 · EXECUTIVE DASHBOARD
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">
              Persisted PostgreSQL Aggregates
            </span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-foreground">
            Repository Intelligence & Risk Overview
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/security">
              <ShieldAlert className="h-3.5 w-3.5" />
              Security Analytics
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/code-review/analytics">
              <GitPullRequest className="h-3.5 w-3.5" />
              AI Review Analytics
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/reports">
              <FileText className="h-3.5 w-3.5" />
              Export Reports
            </Link>
          </Button>
        </div>
      </div>

      {/* Top KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Repositories</span>
              <FolderGit2 className="h-3.5 w-3.5 text-cyan-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold text-foreground">
              {kpis.totalRepositories}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {kpis.analyzedRepositories} analyzed · {kpis.totalSourceFiles} source files
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Indexed RAG Chunks</span>
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold text-foreground">
              {kpis.totalIndexedChunks.toLocaleString()}
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              Local MiniLM 384-d vectors
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Static Security Findings</span>
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold text-foreground">
              {kpis.securityFindingsOpen}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                open / {kpis.securityFindingsTotal} total
              </span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {kpis.securityCriticalHighOpen} crit/high open · {kpis.securityFindingsResolved}{" "}
              resolved
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1.5">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>AI Code Reviews</span>
              <Bot className="h-3.5 w-3.5 text-amber-400" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-bold text-foreground">
              {kpis.codeReviewSessionsTotal}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">sessions</span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground">
              {kpis.reviewFindingsUniqueCurrentOpen} open current findings (
              {kpis.reviewFindingsHistoricalTotal} historical)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Health Overview & Distribution */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              Composite Repository Health
            </CardTitle>
            <CardDescription className="text-xs">
              Deterministic estimate over available Security, Quality, AST Architecture &amp; AI
              Review signals.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between rounded-md border border-border bg-secondary/30 p-3">
              <div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  WORKSPACE AVG ({healthSummary.scoredRepositoryCount} scored)
                </div>
                <div className="mt-1 font-mono text-3xl font-bold text-foreground">
                  {healthSummary.averageScore !== null
                    ? `${healthSummary.averageScore}/100`
                    : "Not enough data"}
                </div>
              </div>
              {healthSummary.insufficientDataCount > 0 && (
                <Badge variant="secondary">
                  {healthSummary.insufficientDataCount} awaiting analysis
                </Badge>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Estimated composite indicator; repositories lacking completed analyses display
              &quot;Not enough data&quot; rather than a synthetic score.
            </p>
          </CardContent>
        </Card>

        <div className="lg:col-span-7">
          <BarDistributionChart
            title="Repository Health Distribution"
            subtitle="Scored repositories vs repositories lacking analysis data"
            data={healthDistributionData}
          />
        </div>
      </div>

      {/* Repositories Requiring Attention & Pipeline Status */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Repositories Requiring Attention
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {repositoriesRequiringAttention.length === 0 ? (
              <p className="py-4 text-muted-foreground">
                No repositories currently flagged in Moderate/Attention health bands.
              </p>
            ) : (
              repositoriesRequiringAttention.map((item) => (
                <div
                  key={item.repositoryId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-background/50 p-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/repositories/${item.repositoryId}/analytics`}
                      className="font-mono font-semibold text-cyan-300 hover:underline"
                    >
                      {item.fullName}
                    </Link>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      {item.counts.criticalHighSecurityFindings} crit/high sec ·{" "}
                      {item.counts.openReviewFindings} open AI findings ·{" "}
                      {item.counts.dependencyCycles} cycles
                    </p>
                  </div>
                  <HealthBandBadge band={item.band} score={item.score} />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileCode2 className="h-4 w-4 text-cyan-400" />
              Latest Pipeline Status
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-72 space-y-2 overflow-auto text-xs">
            {latestPipelineStatuses.map((row) => (
              <div
                key={row.repositoryId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-background/50 p-2.5"
              >
                <Link
                  href={`/repositories/${row.repositoryId}/analytics`}
                  className="truncate font-mono text-foreground hover:text-cyan-300"
                >
                  {row.repositoryName}
                </Link>
                <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                  <Badge variant="secondary">ING: {row.ingestionStatus}</Badge>
                  <Badge variant="secondary">CI: {row.codeIntelligenceStatus ?? "NONE"}</Badge>
                  <Badge variant="secondary">SEC: {row.securityScanStatus ?? "NONE"}</Badge>
                  <Badge variant="secondary">RAG: {row.ragIndexStatus ?? "NONE"}</Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Recent Security Findings, Recent AI Reviews & Activity */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Recent Security Findings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {recentSecurityFindings.length === 0 ? (
              <p className="text-muted-foreground">No static ScanFinding records persisted yet.</p>
            ) : (
              recentSecurityFindings.slice(0, 6).map((f) => (
                <div key={f.id} className="rounded border border-border/70 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant={
                        f.severity === "CRITICAL" || f.severity === "HIGH"
                          ? "destructive"
                          : "warning"
                      }
                    >
                      {f.severity}
                    </Badge>
                    <span className="font-mono text-[10px] text-muted-foreground">{f.status}</span>
                  </div>
                  <p className="mt-1 truncate font-medium text-foreground">{f.title}</p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                    {f.repositoryName} · {f.relativePath}:L{f.startLine}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Recent AI Code Reviews</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {recentCodeReviews.length === 0 ? (
              <p className="text-muted-foreground">No AI CodeReview sessions recorded yet.</p>
            ) : (
              recentCodeReviews.map((rev) => (
                <Link
                  key={rev.id}
                  href={`/repositories/${rev.repositoryId}/code-review`}
                  className="block rounded border border-border/70 p-2 hover:bg-secondary/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-cyan-300">
                      {rev.repositoryName}
                    </span>
                    <Badge variant={rev.status === "COMPLETED" ? "default" : "secondary"}>
                      {rev.status}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {rev.scope} · {rev.findingsCount} findings · {rev.recommendationsCount}{" "}
                    refactors
                  </p>
                </Link>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-emerald-400" />
              Recent Persisted Activity
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-80 space-y-2 overflow-auto text-xs">
            {recentActivity.map((act) => (
              <div key={act.id} className="rounded border border-border/70 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    {act.title}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {formatRelativeDate(act.timestamp)}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {act.repositoryName} · {act.status} · {act.details}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
