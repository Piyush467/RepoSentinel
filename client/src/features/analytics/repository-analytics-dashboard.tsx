"use client";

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
        <LoadingState label="Computing repository analytics, AST intelligence, and health breakdown..." />
      </div>
    );
  }

  if (analyticsQuery.error || !analyticsQuery.data) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorState
          title="Repository analytics unavailable"
          description={
            analyticsQuery.error instanceof ApiClientError
              ? analyticsQuery.error.message
              : "Could not load repository analytics."
          }
          onRetry={() => void analyticsQuery.refetch()}
        />
      </div>
    );
  }

  const data = analyticsQuery.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="ghost" className="-ml-2 h-8">
              <Link href={`/repositories/${repositoryId}`}>
                <ArrowLeft className="h-3.5 w-3.5" />
                Repository
              </Link>
            </Button>
            <Badge variant="cyan" className="font-mono text-[10px]">
              PART 10 · REPOSITORY ANALYTICS
            </Badge>
          </div>
          <h1 className="mt-1 text-xl font-semibold text-foreground">{data.repository.fullName}</h1>
          <p className="text-xs text-muted-foreground">
            Health posture, composition, AST dependency graph, quality hotspots, security &amp;
            review metrics
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/repositories/${repositoryId}/code-review`}>Code Review</Link>
          </Button>
          <Button asChild size="sm">
            <Link href={`/reports?repoId=${repositoryId}`}>
              <FileText className="h-3.5 w-3.5" />
              Export PDF / CSV
            </Link>
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(
          [
            { id: "overview", label: "Overview & Health", icon: Activity },
            { id: "composition", label: "Composition & RAG", icon: Boxes },
            { id: "intelligence", label: "Code Intelligence", icon: Network },
            { id: "quality", label: "Code Quality", icon: Code2 },
            { id: "security-review", label: "Security & AI Reviews", icon: ShieldAlert },
            { id: "history", label: "Run History", icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={activeTab === tab.id ? "default" : "outline"}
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
          <Info className="h-3.5 w-3.5 text-cyan-400" />
          Data Coverage &amp; Measurement Boundaries ({data.health.analysisCoveragePercent}%
          pipelines complete)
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
                  <CardTitle className="text-base">Repository Health Score</CardTitle>
                  <CardDescription className="text-xs">
                    {data.health.formulaDescription}
                  </CardDescription>
                </div>
                <div className="text-right font-mono">
                  <div className="text-2xl font-bold text-foreground">
                    {data.health.score !== null ? `${data.health.score}/100` : "Not enough data"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">{data.health.label}</div>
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
                      <ul className="mt-1.5 list-disc pl-4 font-mono text-[11px] text-amber-300">
                        {factor.deductions.map((d, idx) => (
                          <li key={idx}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">{data.health.disclaimer}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "composition" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Total / Eligible Files</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.composition.eligibleFiles} / {data.composition.totalFiles}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Analyzable Files</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.composition.analyzableFilesCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Indexed RAG Chunks</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.composition.indexedChunkCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Embedding Model</CardDescription>
              </CardHeader>
              <CardContent className="truncate font-mono text-xs text-cyan-300">
                {data.composition.embeddingModel ?? "Not indexed"}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Language Distribution"
              data={data.composition.languageDistribution.map((l) => ({
                label: l.language,
                value: l.fileCount,
                tone: "cyan",
              }))}
            />
            <BarDistributionChart
              title="File Extensions"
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
                <CardDescription className="text-xs">AST Symbols</CardDescription>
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
                <CardDescription className="text-xs">Internal / External Deps</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeIntelligence.internalDependencies} /{" "}
                {data.codeIntelligence.externalDependencies}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Unresolved Imports</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold text-amber-300">
                {data.codeIntelligence.unresolvedDependencies}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Circular Cycles</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold text-red-400">
                {data.codeIntelligence.cycleCount}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Symbols by AST Kind"
              data={data.codeIntelligence.symbolsByKind.map((s) => ({
                label: s.kind,
                value: s.count,
                tone: "emerald",
              }))}
            />
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <GitBranch className="h-4 w-4 text-cyan-400" />
                  Most Connected Files
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {data.codeIntelligence.mostConnectedFiles.length === 0 ? (
                  <p className="text-muted-foreground">No internal file dependencies resolved.</p>
                ) : (
                  data.codeIntelligence.mostConnectedFiles.map((f) => (
                    <div
                      key={f.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{f.relativePath}</span>
                      <span className="shrink-0 text-[11px] text-cyan-300">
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
                <CardDescription className="text-xs">Measured Files</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeQuality.measuredFileCount}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Avg Maintainability</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeQuality.avgMaintainabilityIndex ?? "N/A"}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Max Cyclomatic</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeQuality.maxCyclomaticComplexity ?? "N/A"}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription className="text-xs">Duplicate Blocks</CardDescription>
              </CardHeader>
              <CardContent className="font-mono text-xl font-bold">
                {data.codeQuality.totalDuplicateBlocks}
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <BarDistributionChart
              title="Complexity Distribution (Max Cyclomatic per File)"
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
                <CardTitle className="text-sm">Complexity Hotspots</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {data.codeQuality.complexityHotspots.length === 0 ? (
                  <p className="text-muted-foreground">No quality metrics persisted yet.</p>
                ) : (
                  data.codeQuality.complexityHotspots.map((h) => (
                    <div
                      key={h.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{h.relativePath}</span>
                      <span className="shrink-0 text-[11px] text-amber-300">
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
            title="Static Security Scan Findings by Severity"
            subtitle={`Open: ${data.securitySummary.openFindings} · Resolved: ${data.securitySummary.resolvedFindings}`}
            data={Object.entries(data.securitySummary.bySeverity).map(([severity, count]) => ({
              label: severity,
              value: count,
              tone: severity === "CRITICAL" || severity === "HIGH" ? "red" : "amber",
            }))}
          />
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">AI Code Review &amp; Patch Posture</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs font-mono">
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Review Sessions (Completed / Total)</span>
                <span>
                  {data.reviewSummary.completedSessions} / {data.reviewSummary.totalSessions}
                </span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Latest Review Findings (Open / Total)</span>
                <span>
                  {data.reviewSummary.latestReviewFindingsOpen} /{" "}
                  {data.reviewSummary.latestReviewFindingsTotal}
                </span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">Refactoring Recommendations</span>
                <span>{data.reviewSummary.totalRecommendations}</span>
              </div>
              <div className="flex justify-between rounded border border-border/70 p-2.5">
                <span className="text-muted-foreground">
                  Proposed Safe Patches (NOT auto-applied)
                </span>
                <span>{data.reviewSummary.totalPatches}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "history" &&
        (historyQuery.isLoading ? (
          <LoadingState label="Loading persisted execution run history..." />
        ) : historyQuery.error || !historyQuery.data ? (
          <ErrorState
            description="Could not fetch repository analytics history."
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
                    Security Scans ({historyQuery.data.securityScans.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs font-mono">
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
                    AI Code Reviews ({historyQuery.data.codeReviews.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs font-mono">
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
