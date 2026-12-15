"use client";

import { Stat } from "@/components/layout/stat";
import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import Link from "next/link";
import type { HealthBand } from "@reposentinel/shared";
import { FileText, FolderGit2 } from "lucide-react";
import { BarDistributionChart } from "@/components/charts/analytics-charts";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
    recentActivity,
    latestPipelineStatuses,
    recentCodeReviews,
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
    <div className="animate-rise mx-auto max-w-5xl space-y-10">
      <PageHeader
        title="Insights"
        description="Health, risk and activity across every repository."
        actions={
          <>
            <Button asChild variant="ghost">
              <Link href="/code-review/analytics">Review trends</Link>
            </Button>
            <Button asChild>
              <Link href="/reports">
                <FileText className="h-4 w-4" />
                Export report
              </Link>
            </Button>
          </>
        }
      />

      <section aria-label="Health" className="grid gap-8 lg:grid-cols-[auto_1fr] lg:gap-16">
        <div>
          <p className="text-sm font-semibold">Average health</p>
          {healthSummary.averageScore !== null ? (
            <p className="font-display text-8xl leading-none font-bold tracking-tighter tabular-nums">
              {healthSummary.averageScore}
              <span className="text-2xl font-semibold text-muted-foreground">/100</span>
            </p>
          ) : (
            <p className="font-display mt-2 text-3xl font-bold">Not enough data</p>
          )}
          <p className="mt-2 max-w-xs text-xs text-muted-foreground">
            An estimate from completed analyses. {healthSummary.scoredRepositoryCount} scored,{" "}
            {healthSummary.insufficientDataCount} waiting.
          </p>
        </div>
        <dl className="grid grid-cols-2 content-center gap-x-6 gap-y-8">
          <Stat label="Repositories" value={kpis.totalRepositories.toLocaleString()} />
          <Stat label="Source files" value={kpis.totalSourceFiles.toLocaleString()} />
          <Stat
            label={`Open findings, ${kpis.securityCriticalHighOpen} critical or high`}
            value={kpis.securityFindingsOpen.toLocaleString()}
          />
          <Stat label="AI reviews run" value={kpis.codeReviewSessionsTotal.toLocaleString()} />
        </dl>
      </section>

      <section aria-labelledby="attention-heading">
        <h2 id="attention-heading" className="text-lg font-semibold">
          Needs attention
        </h2>
        {repositoriesRequiringAttention.length === 0 ? (
          <p className="mt-3 text-[13px] text-muted-foreground">Nothing is flagged right now.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {repositoriesRequiringAttention.map((item) => (
              <li key={item.repositoryId}>
                <Link
                  href={`/repositories/${item.repositoryId}/analytics`}
                  className="flex flex-wrap items-center justify-between gap-3 py-4 hover:bg-subtle sm:px-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{item.repositoryName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {item.counts.criticalHighSecurityFindings} critical or high ·{" "}
                      {item.counts.openReviewFindings} open review findings ·{" "}
                      {item.counts.dependencyCycles} import cycles
                    </span>
                  </span>
                  <HealthBandBadge band={item.band} score={item.score} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="status-heading">
        <h2 id="status-heading" className="text-lg font-semibold">
          Analysis status
        </h2>
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {latestPipelineStatuses.map((row) => (
            <li
              key={row.repositoryId}
              className="flex flex-wrap items-center justify-between gap-3 py-3 sm:px-3"
            >
              <Link
                href={`/repositories/${row.repositoryId}/analytics`}
                className="truncate text-sm font-semibold hover:text-primary"
              >
                {row.repositoryName}
              </Link>
              <span className="flex flex-wrap gap-1.5">
                {[
                  ["Import", row.ingestionStatus],
                  ["Code map", row.codeIntelligenceStatus],
                  ["Security", row.securityScanStatus],
                  ["Search", row.ragIndexStatus],
                ].map(([label, status]) => (
                  <Badge
                    key={label}
                    variant={
                      status === "COMPLETED"
                        ? "default"
                        : status === "FAILED"
                          ? "destructive"
                          : status === "PARTIAL"
                            ? "warning"
                            : "secondary"
                    }
                  >
                    {label}: {status ? status.replace(/_/g, " ").toLowerCase() : "not run"}
                  </Badge>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {recentCodeReviews.length > 0 && (
        <section aria-labelledby="reviews-heading">
          <h2 id="reviews-heading" className="text-lg font-semibold">
            Recent AI reviews
          </h2>
          <ul className="mt-3 divide-y divide-border border-y border-border">
            {recentCodeReviews.map((rev) => (
              <li key={rev.id}>
                <Link
                  href={`/repositories/${rev.repositoryId}/code-review`}
                  className="flex flex-wrap justify-between gap-2 py-3 hover:bg-subtle sm:px-3"
                >
                  <span className="text-sm font-semibold">{rev.repositoryName}</span>
                  <span className="text-xs text-muted-foreground">
                    {rev.status.toLowerCase()} · {rev.findingsCount} findings ·{" "}
                    {rev.recommendationsCount} refactors
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <BarDistributionChart
        title="Health across repositories"
        subtitle="How many repositories fall in each band"
        data={healthDistributionData}
      />

      <section aria-labelledby="activity-heading">
        <h2 id="activity-heading" className="text-lg font-semibold">
          Recent activity
        </h2>
        <ol className="mt-3 divide-y divide-border border-y border-border">
          {recentActivity.slice(0, 8).map((act) => (
            <li key={act.id} className="flex flex-wrap justify-between gap-2 py-3 sm:px-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium">{act.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {act.repositoryName} · {act.details}
                </span>
              </span>
              <time className="text-xs text-muted-foreground" dateTime={act.timestamp}>
                {formatRelativeDate(act.timestamp)}
              </time>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
