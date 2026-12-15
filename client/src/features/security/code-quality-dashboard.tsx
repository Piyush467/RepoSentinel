"use client";

import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/layout/page-header";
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
      setActionError(err instanceof ApiClientError ? err.message : "Couldn’t start the scan.");
    }
  };

  if (reposQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading repositories…" />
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
          title="Nothing to measure yet"
          description="Upload or import a repository first."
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
      <PageHeader
        title="Quality"
        description="Where the code is complex, duplicated or hard to change."
        meta={<ScanStatusBadge status={latestScan?.status} />}
        actions={
          <>
            <Select
              aria-label="Repository"
              value={selectedRepoId}
              onChange={(e) => {
                setManualRepoId(e.target.value);
                setSelectedFindingId(null);
              }}
            >
              {completedRepos.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.name}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Refresh"
              title="Refresh"
              onClick={() => void qualityQuery.refetch()}
              disabled={qualityQuery.isFetching}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!selectedRepoId || triggerMutation.isPending || isScanning}
              onClick={() => void handleRunScan()}
            >
              <Play className="h-3.5 w-3.5" />
              {isScanning ? "Analyzing..." : latestScan ? "Scan again" : "Run scan"}
            </Button>
          </>
        }
      />

      {actionError && (
        <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/8 p-3 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {qualityQuery.isLoading ? (
        <LoadingState label="Loading quality results…" />
      ) : qualityQuery.isError ? (
        <ErrorState
          title="Couldn’t load quality results"
          description={qualityQuery.error.message}
          onRetry={() => void qualityQuery.refetch()}
        />
      ) : !summary?.hasScan || !metrics ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title="Not measured yet"
          description="Run a scan to find complex functions, deep nesting and duplicated code."
          badge={
            <Button
              type="button"
              size="sm"
              disabled={triggerMutation.isPending}
              onClick={() => void handleRunScan()}
            >
              <Play className="h-3.5 w-3.5" />
              Run scan
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Maintainability</CardDescription>
                <CardTitle className="text-2xl text-success">
                  {metrics.averageMaintainabilityIndex !== null
                    ? `${metrics.averageMaintainabilityIndex} / 100`
                    : "N/A"}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Parsed: {metrics.astAnalyzedFileCount} · Text-only: {metrics.textOnlyFileCount}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Complexity</CardDescription>
                <CardTitle className="text-2xl">Max {metrics.maxCyclomaticComplexity}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Avg {metrics.averageCyclomaticComplexity} across {metrics.totalFunctions} functions
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Nesting</CardDescription>
                <CardTitle className="text-2xl">Depth {metrics.maxNestingDepth}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Max fn {metrics.maxFunctionLength} lines · Max params {metrics.maxParameterCount}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Duplicate blocks</CardDescription>
                <CardTitle className="text-2xl">{metrics.duplicateCandidateCount}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Window &ge; {metrics.thresholds.duplicateMinTokens} tokens
              </CardContent>
            </Card>
          </div>

          <details className="group rounded-lg border border-border bg-card px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-foreground">
              How these numbers are calculated
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              JavaScript, TypeScript and Python are parsed. Other languages are measured by line
              count.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs text-foreground md:grid-cols-2">
              <div className="rounded-md border border-border bg-subtle p-3 text-xs">
                <div className="font-medium">Complexity</div>
                <div className="mt-1 text-foreground">
                  1 + decision nodes (if, elif, for, while, case, catch/except, ternary, &amp;&amp;,
                  ||, ??)
                </div>
                <div className="mt-2 font-medium">Maintainability (0–100)</div>
                <div className="mt-1 text-foreground">
                  clamp(100 - 3.5*max(0, avgCC-1) - 0.15*maxFnLen - 4.0*maxDepth - 0.03*LOC, 0, 100)
                </div>
              </div>
              <div className="rounded-md border border-border bg-subtle p-3 text-xs">
                <div className="font-medium">When we warn</div>
                <ul className="mt-1 space-y-1 text-foreground">
                  <li>
                    Complexity &gt; {metrics.thresholds.maxCyclomaticComplexity} · Function &gt;{" "}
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
            </div>
          </details>

          {/* Complexity Hotspots & Duplicate Candidates */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FileCode2 className="h-4 w-4 text-primary" />
                  Most complex files
                </CardTitle>
                <CardDescription className="text-xs">
                  Ranked by complexity, then function length.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {summary.hotspotFiles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No files to measure.</p>
                ) : (
                  <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                    {summary.hotspotFiles.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-md border border-border bg-subtle p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-primary">{f.relativePath}</span>
                          <Badge variant="secondary" className="text-xs">
                            {f.language}
                          </Badge>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-3 font-mono text-xs text-foreground">
                          <span>Lines: {f.lineCount}</span>
                          <span>Functions: {f.functionCount}</span>
                          <span>Complexity: {f.maxCyclomaticComplexity}</span>
                          <span>Depth: {f.maxNestingDepth}</span>
                          <span>
                            Maintainability:{" "}
                            {f.maintainabilityIndex !== null ? f.maintainabilityIndex : "N/A"}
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
                  <Copy className="h-4 w-4 text-warning" />
                  Duplicated code
                </CardTitle>
                <CardDescription className="text-xs">
                  Blocks that match apart from names and values.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {metrics.duplicateCandidates.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No duplicated blocks (&ge; {metrics.thresholds.duplicateMinTokens} tokens)
                    found.
                  </p>
                ) : (
                  <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                    {metrics.duplicateCandidates.map((dup, idx) => (
                      <div
                        key={`${dup.fingerprint}-${idx}`}
                        className="rounded-md border border-border bg-subtle p-2.5 font-mono text-xs"
                      >
                        <div className="text-warning">
                          {dup.tokenCount} tokens · ~{dup.lineCount} lines
                        </div>
                        <div className="mt-1 text-foreground truncate">
                          A: {dup.fileA}:{dup.startLineA}-{dup.endLineA}
                        </div>
                        <div className="text-muted-foreground truncate">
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
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Quality findings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {qualityFindings.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Every function and file is within limits.
                  </p>
                ) : (
                  qualityFindings.map((finding) => (
                    <button
                      key={finding.id}
                      type="button"
                      onClick={() => setSelectedFindingId(finding.id)}
                      className={`w-full rounded-md border p-3 text-left transition-colors ${
                        selectedFinding?.id === finding.id
                          ? "border-success/30 bg-success/8"
                          : "border-border bg-subtle hover:bg-secondary/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SeverityBadge severity={finding.severity} />
                        <FindingStatusBadge status={finding.status} />
                        <span className="ml-auto font-mono text-xs text-muted-foreground">
                          {finding.ruleId}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-medium text-foreground">
                        {finding.title}
                      </div>
                      <div className="mt-1 font-mono text-xs text-primary truncate">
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
