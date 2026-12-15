"use client";

import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Boxes,
  Code2,
  FileText,
  GitBranch,
  History,
  Info,
  Network,
  ShieldAlert,
} from "lucide-react";
import { BarDistributionChart } from "@/components/charts/analytics-charts";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import {
  useRepositoryAnalyticsHistoryQuery,
  useRepositoryAnalyticsQuery,
} from "@/hooks/use-analytics";
import { ApiClientError } from "@/lib/api-client";

type RepoAnalyticsTab =
  "overview" | "composition" | "intelligence" | "quality" | "security-review" | "history";

export function RepositoryAnalyticsDashboard({ repositoryId }: { repositoryId: string }) {
  const [activeTab, setActiveTab] = React.useState<RepoAnalyticsTab>("overview");
  const analyticsQuery = useRepositoryAnalyticsQuery(repositoryId);
  const historyQuery = useRepositoryAnalyticsHistoryQuery(repositoryId, activeTab === "history");

  if (analyticsQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading analytics…" />
      </div>
    );
  }

  if (analyticsQuery.error || !analyticsQuery.data) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorState
          title="Couldn’t load analytics"
          description={
            analyticsQuery.error instanceof ApiClientError
              ? analyticsQuery.error.message
              : "Please try again."
          }
          onRetry={() => void analyticsQuery.refetch()}
        />
      </div>
    );
  }

  const data = analyticsQuery.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <Link
          href={`/repositories/${repositoryId}`}
          className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Repository
        </Link>
        <PageHeader
          title="Analytics"
          description={`Health and history for ${data.repository.fullName}.`}
          actions={
            <>
              <Button asChild variant="outline">
                <Link href={`/repositories/${repositoryId}/code-review`}>Review</Link>
              </Button>
              <Button asChild>
                <Link href={`/reports?repoId=${repositoryId}`}>
                  <FileText className="h-4 w-4" />
                  Export
                </Link>
              </Button>
            </>
          }
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(
          [
            { id: "overview", label: "Health", icon: Activity },
            { id: "composition", label: "Files", icon: Boxes },
            { id: "intelligence", label: "Code map", icon: Network },
            { id: "quality", label: "Quality", icon: Code2 },
            { id: "security-review", label: "Security and reviews", icon: ShieldAlert },
            { id: "history", label: "History", icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={activeTab === tab.id ? "tabActive" : "tab"}
              onClick={() => setActiveTab(tab.id)}
              className="gap-1.5 text-xs"
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </Button>
          );
        })}
      </div>

      {/* Coverage / unavailable metrics disclosure */}
      <div className="rounded-md border border-border bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Info className="h-3.5 w-3.5 text-primary" />
          What’s covered ({data.health.analysisCoveragePercent}% of analyses done)
        </div>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
          {data.unavailableMetricsNotice.map((notice, i) => (
            <li key={i}>{notice}</li>
          ))}
        </ul>
      </div>

      {activeTab === "overview" && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Health score</CardTitle>
                  <CardDescription className="text-xs">
                    {data.health.formulaDescription}
                  </CardDescription>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold text-foreground">
                    {data.health.score !== null ? `${data.health.score}/100` : "Not enough data"}
                  </div>
                  <div className="text-xs text-muted-foreground">{data.health.label}</div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.health.factors.map((factor) => (
                  <div
                    key={factor.key}
                    className="rounded-md border border-border bg-background/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {factor.factor} ({factor.weight}%)
                      </span>
                      <Badge variant={factor.available ? "default" : "secondary"}>
                        {factor.available && factor.score !== null
                          ? `${factor.score}/100`
                          : "Unavailable"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-muted-foreground">{factor.summary}</p>
                    {factor.deductions.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-4 text-xs text-warning">
                        {factor.deductions.map((d, idx) => (
                          <li key={idx}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{data.health.disclaimer}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "composition" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Total / eligible files</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.composition.eligibleFiles} / {data.composition.totalFiles}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Analysable files</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.composition.analyzableFilesCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Searchable passages</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.composition.indexedChunkCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Search model</CardDescription>
              </CardHeader>
              <CardContent className="truncate text-xs text-primary">
                {data.composition.embeddingModel ?? "Not indexed"}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Languages"
              data={data.composition.languageDistribution.map((l) => ({
                label: l.language,
                value: l.fileCount,
                tone: "cyan",
              }))}
            />
            <BarDistributionChart
              title="File types"
              data={data.composition.extensionDistribution.map((e) => ({
                label: e.extension,
                value: e.fileCount,
                tone: "emerald",
              }))}
            />
          </div>
        </div>
      )}

      {activeTab === "intelligence" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Symbols</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeIntelligence.totalSymbols}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  ({data.codeIntelligence.exportedSymbolsCount} exported)
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Internal / external imports</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.codeIntelligence.internalDependencies} /{" "}
                {data.codeIntelligence.externalDependencies}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Unresolved imports</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold text-warning">
                {data.codeIntelligence.unresolvedDependencies}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Import cycles</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold text-danger">
                {data.codeIntelligence.cycleCount}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Symbols by kind"
              data={data.codeIntelligence.symbolsByKind.map((s) => ({
                label: s.kind,
                value: s.count,
                tone: "emerald",
              }))}
            />
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <GitBranch className="h-4 w-4 text-primary" />
                  Most connected files
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {data.codeIntelligence.mostConnectedFiles.length === 0 ? (
                  <p className="text-muted-foreground">No files import each other yet.</p>
                ) : (
                  data.codeIntelligence.mostConnectedFiles.map((f) => (
                    <div
                      key={f.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{f.relativePath}</span>
                      <span className="shrink-0 text-xs text-primary">
                        {f.incomingCount} in · {f.outgoingCount} out
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {activeTab === "quality" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Files measured</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.codeQuality.measuredFileCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Average maintainability</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.codeQuality.avgMaintainabilityIndex ?? "N/A"}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Highest complexity</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.codeQuality.maxCyclomaticComplexity ?? "N/A"}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Duplicate blocks</CardDescription>
              </CardHeader>
              <CardContent className="text-xl font-bold">
                {data.codeQuality.totalDuplicateBlocks}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Complexity by file"
              data={data.codeQuality.complexityDistribution.map((b) => ({
                label: b.bucket,
                value: b.count,
                tone: b.bucket.startsWith("16")
                  ? "red"
                  : b.bucket.startsWith("11")
                    ? "amber"
                    : "emerald",
              }))}
            />
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Most complex files</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {data.codeQuality.complexityHotspots.length === 0 ? (
                  <p className="text-muted-foreground">Not measured yet.</p>
                ) : (
                  data.codeQuality.complexityHotspots.map((h) => (
                    <div
                      key={h.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{h.relativePath}</span>
                      <span className="shrink-0 text-xs text-warning">
                        CC {h.maxCyclomaticComplexity} · nest {h.maxNestingDepth} · dup{" "}
                        {h.duplicateBlockCount}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {activeTab === "security-review" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <BarDistributionChart
            title="Scan findings by severity"
            subtitle={`Open: ${data.securitySummary.openFindings} · Resolved: ${data.securitySummary.resolvedFindings}`}
            data={Object.entries(data.securitySummary.bySeverity).map(([severity, count]) => ({
              label: severity,
              value: count,
              tone: severity === "CRITICAL" || severity === "HIGH" ? "red" : "amber",
            }))}
          />
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">AI review</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Reviews (completed / total)</span>
                <span>
                  {data.reviewSummary.completedSessions} / {data.reviewSummary.totalSessions}
                </span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Findings (open / total)</span>
                <span>
                  {data.reviewSummary.latestReviewFindingsOpen} /{" "}
                  {data.reviewSummary.latestReviewFindingsTotal}
                </span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Refactoring ideas</span>
                <span>{data.reviewSummary.totalRecommendations}</span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Patches (never auto-applied)</span>
                <span>{data.reviewSummary.totalPatches}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "history" &&
        (historyQuery.isLoading ? (
          <LoadingState label="Loading history…" />
        ) : historyQuery.error || !historyQuery.data ? (
          <ErrorState
            description="Couldn’t load history."
            onRetry={() => void historyQuery.refetch()}
          />
        ) : (
          <div className="space-y-4">
            <div className="rounded border border-border bg-secondary/25 px-3 py-2 text-xs text-muted-foreground">
              {historyQuery.data.limitationNotice}
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    Security scans ({historyQuery.data.securityScans.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs">
                  {historyQuery.data.securityScans.length === 0 ? (
                    <p className="text-muted-foreground">No scans recorded.</p>
                  ) : (
                    historyQuery.data.securityScans.map((s) => (
                      <div
                        key={s.id}
                        className="flex justify-between rounded border border-border/70 p-2"
                      >
                        <span>
                          {s.status} · {s.totalFindings} findings
                        </span>
                        <span className="text-muted-foreground">
                          {formatRelativeDate(s.timestamp)}
                        </span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    AI reviews ({historyQuery.data.codeReviews.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs">
                  {historyQuery.data.codeReviews.length === 0 ? (
                    <p className="text-muted-foreground">No reviews recorded.</p>
                  ) : (
                    historyQuery.data.codeReviews.map((c) => (
                      <div
                        key={c.id}
                        className="flex justify-between rounded border border-border/70 p-2"
                      >
                        <span>
                          {c.scope} · {c.status} · {c.findingsCount} findings
                        </span>
                        <span className="text-muted-foreground">
                          {formatRelativeDate(c.timestamp)}
                        </span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        ))}
    </div>
  );
}
