"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { FindingStatus } from "@reposentinel/shared";
import { Activity, AlertTriangle, Copy, FileCode2, Gauge, Play, RefreshCw } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import {
  isActiveSecurityScanStatus,
  useQualitySummaryQuery,
  useRepositoryFindingsQuery,
  useTriggerSecurityScanMutation,
  useUpdateFindingStatusMutation,
} from "@/hooks/use-security-analysis";
import { ApiClientError } from "@/lib/api-client";
import { FindingDetailPanel } from "./finding-detail-panel";
import { FindingStatusBadge, ScanStatusBadge, SeverityBadge } from "./security-badges";

export function CodeQualityDashboard() {
  const searchParams = useSearchParams();
  const initialRepoId = searchParams.get("repoId") ?? "";

  const reposQuery = useRepositoriesQuery();
  const completedRepos = React.useMemo(
    () => (reposQuery.data ?? []).filter((repo) => repo.status === "COMPLETED"),
    [reposQuery.data],
  );

  const [manualRepoId, setManualRepoId] = React.useState<string>(initialRepoId);
  const selectedRepoId = manualRepoId || completedRepos[0]?.id || "";
  const [selectedFindingId, setSelectedFindingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const qualityQuery = useQualitySummaryQuery(selectedRepoId, Boolean(selectedRepoId));
  const findingsQuery = useRepositoryFindingsQuery(
    selectedRepoId,
    { page: 1, limit: 25, category: "CODE_QUALITY" },
    Boolean(selectedRepoId) && Boolean(qualityQuery.data?.hasScan),
  );

  const triggerMutation = useTriggerSecurityScanMutation(selectedRepoId);
  const updateStatusMutation = useUpdateFindingStatusMutation(selectedRepoId);

  const handleRunScan = async () => {
    if (!selectedRepoId) return;
    setActionError(null);
    try {
      await triggerMutation.mutateAsync();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to start analysis scan.",
      );
    }
  };

  if (reposQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading ingested repositories for code quality inspection..." />
      </div>
    );
  }

  if (reposQuery.isError) {
    return (
      <div className="mx-auto max-w-6xl">
        <ErrorState
          title="Unable to load repositories"
          description={reposQuery.error.message}
          onRetry={() => void reposQuery.refetch()}
        />
      </div>
    );
  }

  if (completedRepos.length === 0) {
    return (
      <div className="mx-auto max-w-6xl">
        <EmptyState
          icon={<Gauge className="h-5 w-5" />}
          title="No completed repositories available"
          description="Upload or import a repository before computing deterministic AST complexity and code quality metrics."
          badge={
            <Button asChild size="sm">
              <Link href="/repositories">Go to Repositories</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const summary = qualityQuery.data;
  const metrics = summary?.metrics ?? null;
  const latestScan = summary?.latestScan ?? null;
  const isScanning = isActiveSecurityScanStatus(latestScan?.status);
  const qualityFindings = findingsQuery.data?.items ?? [];
  const selectedFinding =
    qualityFindings.find((f) => f.id === selectedFindingId) ?? qualityFindings[0] ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Target Repository
              </div>
              <select
                aria-label="Select repository for code quality metrics"
                value={selectedRepoId}
                onChange={(e) => {
                  setManualRepoId(e.target.value);
                  setSelectedFindingId(null);
                }}
                className="mt-1 h-9 min-w-[240px] rounded-md border border-input bg-[#070b12] px-3 text-xs font-medium text-foreground"
              >
                {completedRepos.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.name} ({repo.fullName})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:pl-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Scan Status
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <ScanStatusBadge status={latestScan?.status} />
                {latestScan && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {latestScan.progress}%
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/security?repoId=${encodeURIComponent(selectedRepoId)}`}>
                Security Dashboard
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void qualityQuery.refetch()}
              disabled={qualityQuery.isFetching}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!selectedRepoId || triggerMutation.isPending || isScanning}
              onClick={() => void handleRunScan()}
            >
              <Play className="h-3.5 w-3.5" />
              {isScanning ? "Analyzing..." : latestScan ? "Re-run Scan" : "Run Analysis Scan"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {actionError && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {qualityQuery.isLoading ? (
        <LoadingState label="Loading AST complexity rollups and duplicate candidates..." />
      ) : qualityQuery.isError ? (
        <ErrorState
          title="Unable to load code quality metrics"
          description={qualityQuery.error.message}
          onRetry={() => void qualityQuery.refetch()}
        />
      ) : !summary?.hasScan || !metrics ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title="No quality metrics computed yet"
          description="Run an analysis scan to compute Tree-sitter cyclomatic complexity, nesting depth, function lengths, maintainability indicators, and token-based duplicate candidates."
          badge={
            <Button
              type="button"
              size="sm"
              disabled={triggerMutation.isPending}
              onClick={() => void handleRunScan()}
            >
              <Play className="h-3.5 w-3.5" />
              Run Analysis Scan
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Maintainability Indicator</CardDescription>
                <CardTitle className="text-2xl font-mono text-emerald-300">
                  {metrics.averageMaintainabilityIndex !== null
                    ? `${metrics.averageMaintainabilityIndex} / 100`
                    : "N/A"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                AST-parsed: {metrics.astAnalyzedFileCount} · Text-only: {metrics.textOnlyFileCount}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Cyclomatic Complexity</CardDescription>
                <CardTitle className="text-2xl font-mono">
                  Max {metrics.maxCyclomaticComplexity}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Avg {metrics.averageCyclomaticComplexity} across {metrics.totalFunctions} functions
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Structure Limits</CardDescription>
                <CardTitle className="text-2xl font-mono">
                  Depth {metrics.maxNestingDepth}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Max fn {metrics.maxFunctionLength} lines · Max params {metrics.maxParameterCount}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Duplicate Blocks</CardDescription>
                <CardTitle className="text-2xl font-mono">
                  {metrics.duplicateCandidateCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Window &ge; {metrics.thresholds.duplicateMinTokens} normalized tokens
              </CardContent>
            </Card>
          </div>

          {/* Transparent Formulas & Thresholds */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Metrics Formulas & Thresholds</CardTitle>
              <CardDescription className="text-xs">
                Deterministic calculations from Tree-sitter ASTs (JS/TS/TSX/Python) and text line
                counts (other languages).
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-xs text-slate-300 md:grid-cols-2">
              <div className="rounded-md border border-border bg-[#070b12] p-3 font-mono text-[11px]">
                <div className="text-cyan-300">Cyclomatic Complexity (CC)</div>
                <div className="mt-1 text-slate-300">
                  1 + decision nodes (if, elif, for, while, case, catch/except, ternary, &amp;&amp;,
                  ||, ??)
                </div>
                <div className="mt-2 text-cyan-300">Maintainability Indicator (0–100)</div>
                <div className="mt-1 text-slate-300">
                  clamp(100 - 3.5*max(0, avgCC-1) - 0.15*maxFnLen - 4.0*maxDepth - 0.03*LOC, 0, 100)
                </div>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] p-3 font-mono text-[11px]">
                <div className="text-emerald-300">Warning Thresholds</div>
                <ul className="mt-1 space-y-1 text-slate-300">
                  <li>
                    CC &gt; {metrics.thresholds.maxCyclomaticComplexity} · Function &gt;{" "}
                    {metrics.thresholds.maxFunctionLength} lines
                  </li>
                  <li>
                    Nesting &gt; {metrics.thresholds.maxNestingDepth} · Params &gt;{" "}
                    {metrics.thresholds.maxParameterCount}
                  </li>
                  <li>
                    File &gt; {metrics.thresholds.maxFileLines} lines · Duplicates &ge;{" "}
                    {metrics.thresholds.duplicateMinTokens} tokens
                  </li>
                </ul>
              </div>
            </CardContent>
          </Card>

          {/* Complexity Hotspots & Duplicate Candidates */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FileCode2 className="h-4 w-4 text-cyan-400" />
                  File Complexity Hotspots
                </CardTitle>
                <CardDescription className="text-xs">
                  Ordered by maximum cyclomatic complexity and function length.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {summary.hotspotFiles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No analyzable files recorded.</p>
                ) : (
                  <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                    {summary.hotspotFiles.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-md border border-border bg-[#070b12] p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-cyan-300">{f.relativePath}</span>
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            {f.language}
                          </Badge>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[11px] text-slate-300">
                          <span>LOC: {f.lineCount}</span>
                          <span>Fns: {f.functionCount}</span>
                          <span>Max CC: {f.maxCyclomaticComplexity}</span>
                          <span>Depth: {f.maxNestingDepth}</span>
                          <span>
                            MI: {f.maintainabilityIndex !== null ? f.maintainabilityIndex : "N/A"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Copy className="h-4 w-4 text-amber-400" />
                  Normalized Duplicate Code Candidates
                </CardTitle>
                <CardDescription className="text-xs">
                  Identical token sequences after identifier/literal normalization.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {metrics.duplicateCandidates.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No duplicate normalized code blocks (&ge;{" "}
                    {metrics.thresholds.duplicateMinTokens} tokens) detected.
                  </p>
                ) : (
                  <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                    {metrics.duplicateCandidates.map((dup, idx) => (
                      <div
                        key={`${dup.fingerprint}-${idx}`}
                        className="rounded-md border border-border bg-[#070b12] p-2.5 font-mono text-[11px]"
                      >
                        <div className="text-amber-300">
                          {dup.tokenCount} tokens · ~{dup.lineCount} lines
                        </div>
                        <div className="mt-1 text-slate-200 truncate">
                          A: {dup.fileA}:{dup.startLineA}-{dup.endLineA}
                        </div>
                        <div className="text-slate-400 truncate">
                          B: {dup.fileB}:{dup.startLineB}-{dup.endLineB}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Code Quality Warnings */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Quality Findings & Threshold Warnings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {qualityFindings.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    All analyzed functions and files are within configured complexity thresholds.
                  </p>
                ) : (
                  qualityFindings.map((finding) => (
                    <button
                      key={finding.id}
                      type="button"
                      onClick={() => setSelectedFindingId(finding.id)}
                      className={`w-full rounded-md border p-3 text-left transition-colors ${
                        selectedFinding?.id === finding.id
                          ? "border-emerald-500/50 bg-emerald-500/5"
                          : "border-border bg-[#070b12] hover:bg-secondary/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SeverityBadge severity={finding.severity} />
                        <FindingStatusBadge status={finding.status} />
                        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                          {finding.ruleId}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-medium text-foreground">
                        {finding.title}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-cyan-300 truncate">
                        {finding.relativePath}:{finding.startLine}
                      </div>
                    </button>
                  ))
                )}
              </CardContent>
            </Card>

            <div className="lg:col-span-5">
              <FindingDetailPanel
                finding={selectedFinding}
                isUpdating={updateStatusMutation.isPending}
                onChangeStatus={(findingId: string, status: FindingStatus) =>
                  void updateStatusMutation.mutateAsync({ findingId, status })
                }
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
