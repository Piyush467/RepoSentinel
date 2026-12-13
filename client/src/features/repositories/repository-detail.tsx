"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { IngestionStatus } from "@reposentinel/shared";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FolderTree,
  GitPullRequest,
  Network,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  isActiveCodeIntelligenceStatus,
  useCodeIntelligenceSummaryQuery,
  useTriggerCodeIntelligenceMutation,
} from "@/hooks/use-code-intelligence";
import {
  useDeleteRepositoryMutation,
  useRepositoryDetailQuery,
  useRepositoryFilesQuery,
  useRetryRepositoryMutation,
} from "@/hooks/use-repositories";
import {
  isActiveSecurityScanStatus,
  useSecuritySummaryQuery,
  useTriggerSecurityScanMutation,
} from "@/hooks/use-security-analysis";
import {
  isActiveIndexingRunStatus,
  useRepositoryIndexingOverviewQuery,
  useTriggerRepositoryIndexingMutation,
} from "@/hooks/use-rag";
import { ApiClientError } from "@/lib/api-client";
import { ScanStatusBadge } from "@/features/security/security-badges";
import {
  formatBytes,
  formatRelativeDate,
  IngestionStatusBadge,
  SourceTypeBadge,
} from "./status-badge";

const PIPELINE_STEPS: readonly IngestionStatus[] = [
  "PENDING",
  "DOWNLOADING",
  "EXTRACTING",
  "INDEXING_FILES",
  "COMPLETED",
];

function getStepIndex(status: IngestionStatus): number {
  const index = PIPELINE_STEPS.indexOf(status);
  return index === -1 ? 0 : index;
}

export function RepositoryDetail({ repositoryId }: { repositoryId: string }) {
  const router = useRouter();
  const [page, setPage] = React.useState(1);
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [selectedLanguage, setSelectedLanguage] = React.useState<string>("");
  const [analyzableOnly, setAnalyzableOnly] = React.useState<boolean | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const detailQuery = useRepositoryDetailQuery(repositoryId);
  const repo = detailQuery.data;

  const filesQuery = useRepositoryFilesQuery(
    repositoryId,
    {
      page,
      limit: 25,
      language: selectedLanguage || undefined,
      search: debouncedSearch || undefined,
      analyzableOnly,
    },
    repo?.status === "COMPLETED",
  );

  const retryMutation = useRetryRepositoryMutation(repositoryId);
  const deleteMutation = useDeleteRepositoryMutation();
  const codeIntelQuery = useCodeIntelligenceSummaryQuery(
    repositoryId,
    repo?.status === "COMPLETED",
  );
  const triggerCodeIntelMutation = useTriggerCodeIntelligenceMutation(repositoryId);
  const securitySummaryQuery = useSecuritySummaryQuery(repositoryId, repo?.status === "COMPLETED");
  const triggerSecurityScanMutation = useTriggerSecurityScanMutation(repositoryId);
  const ragOverviewQuery = useRepositoryIndexingOverviewQuery(
    repositoryId,
    repo?.status === "COMPLETED",
  );
  const triggerRagMutation = useTriggerRepositoryIndexingMutation(repositoryId);

  const handleRetry = async () => {
    setActionError(null);
    try {
      await retryMutation.mutateAsync();
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to retry ingestion.");
    }
  };

  const handleDelete = async () => {
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(repositoryId);
      router.replace("/repositories");
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to delete repository.");
    }
  };

  if (detailQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading repository metadata..." />
      </div>
    );
  }

  if (detailQuery.isError || !repo) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/repositories">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Repositories
          </Link>
        </Button>
        <ErrorState
          title="Unable to load repository"
          description={
            detailQuery.error instanceof Error
              ? detailQuery.error.message
              : "Repository was not found or is inaccessible."
          }
          onRetry={() => {
            void detailQuery.refetch();
          }}
        />
      </div>
    );
  }

  const languagesSorted = Object.entries(repo.languageStats).sort(
    (a, b) => b[1].sizeBytes - a[1].sizeBytes,
  );
  const activeSteps =
    repo.sourceType === "ZIP"
      ? PIPELINE_STEPS.filter((step) => step !== "DOWNLOADING")
      : PIPELINE_STEPS;
  const currentStepIndex = getStepIndex(repo.status);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Link
            href="/repositories"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Repositories
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight text-foreground">{repo.name}</h2>
            <SourceTypeBadge sourceType={repo.sourceType} />
            <IngestionStatusBadge status={repo.status} />
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            {repo.fullName} · branch: {repo.defaultBranch}
            {repo.commitSha ? ` · commit ${repo.commitSha.slice(0, 10)}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href={`/repositories/${repo.id}/pull-requests`}>
              <GitPullRequest className="h-3.5 w-3.5 text-cyan-400" />
              Pull Requests
            </Link>
          </Button>

          {repo.githubUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={repo.githubUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                GitHub
              </a>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void detailQuery.refetch();
              if (repo.status === "COMPLETED") {
                void filesQuery.refetch();
              }
            }}
            disabled={detailQuery.isFetching || filesQuery.isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                detailQuery.isFetching || filesQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            Refresh
          </Button>

          {confirmDelete ? (
            <div className="flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1">
              <span className="text-xs text-red-200">Delete repository?</span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  void handleDelete();
                }}
                disabled={deleteMutation.isPending}
              >
                Confirm
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDelete(false)}
                disabled={deleteMutation.isPending}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5 text-red-400" />
              Delete
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <ErrorState
          title="Operation failed"
          description={actionError}
          onRetry={() => setActionError(null)}
        />
      )}

      {/* Ingestion Pipeline Progress / Error Banner */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Ingestion Pipeline</CardTitle>
          <CardDescription>
            Background BullMQ job status, timestamps, and isolated extraction progress.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            {activeSteps.map((step) => {
              const stepIdx = PIPELINE_STEPS.indexOf(step);
              const isCompleted = repo.status === "COMPLETED" || currentStepIndex > stepIdx;
              const isCurrent = repo.status === step && repo.status !== "COMPLETED";
              const isFailed = repo.status === "FAILED";

              return (
                <div
                  key={step}
                  className={`rounded-md border px-3 py-2 font-mono text-[11px] ${
                    isFailed
                      ? "border-red-500/20 bg-red-950/10 text-red-300/70"
                      : isCompleted
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : isCurrent
                          ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-200"
                          : "border-border bg-[#070b12] text-muted-foreground"
                  }`}
                >
                  {step}
                </div>
              );
            })}
          </div>

          {repo.status === "FAILED" && (
            <div className="flex flex-col gap-3 rounded-md border border-red-500/30 bg-red-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-red-200">Ingestion failed</div>
                  <p className="text-red-200/85">
                    {repo.errorMessage || "An unexpected error occurred during ingestion."}
                  </p>
                  {repo.sourceType === "ZIP" && (
                    <p className="text-[11px] text-red-300/80">
                      Temporary ZIP uploads are deleted after processing for security. Re-upload a
                      valid ZIP archive from the Repositories page to try again.
                    </p>
                  )}
                </div>
              </div>

              {repo.sourceType === "GITHUB" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void handleRetry();
                  }}
                  disabled={retryMutation.isPending}
                  className="shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {retryMutation.isPending ? "Retrying..." : "Retry Import"}
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div className="font-mono text-[10px] text-muted-foreground">
                Eligible Source Files
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-400">
                {repo.eligibleFiles} / {repo.totalFiles}
              </div>
            </div>
            <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div className="font-mono text-[10px] text-muted-foreground">Source / Repo Size</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                {formatBytes(repo.totalSourceSizeBytes)} / {formatBytes(repo.repositorySizeBytes)}
              </div>
            </div>
            <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div className="font-mono text-[10px] text-muted-foreground">Directories</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                {repo.directoryCount}
              </div>
            </div>
            <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div className="font-mono text-[10px] text-muted-foreground">Completed At</div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-300">
                {repo.ingestionCompletedAt
                  ? formatRelativeDate(repo.ingestionCompletedAt)
                  : "In progress"}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Code Intelligence Summary Integration */}
      {repo.status === "COMPLETED" && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Network className="h-4 w-4 text-emerald-400" />
                  <span>Code Intelligence (AST &amp; Dependency Graph)</span>
                </CardTitle>
                <CardDescription>
                  Tree-sitter symbol extraction, import resolution, and cycle detection.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void triggerCodeIntelMutation.mutateAsync();
                  }}
                  disabled={
                    triggerCodeIntelMutation.isPending ||
                    isActiveCodeIntelligenceStatus(codeIntelQuery.data?.latestRun?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {codeIntelQuery.data?.hasAnalysis ? "Re-analyze" : "Analyze"}
                </Button>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/code-intelligence?repoId=${repo.id}`}>Open Explorer</Link>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {codeIntelQuery.isLoading ? (
              <LoadingState label="Loading code intelligence summary..." />
            ) : codeIntelQuery.data?.hasAnalysis && codeIntelQuery.data.latestRun ? (
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Status</div>
                  <div className="mt-1">
                    <Badge
                      variant={
                        codeIntelQuery.data.latestRun.status === "COMPLETED"
                          ? "default"
                          : codeIntelQuery.data.latestRun.status === "FAILED"
                            ? "destructive"
                            : "cyan"
                      }
                    >
                      {codeIntelQuery.data.latestRun.status}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Parsed Files</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                    {codeIntelQuery.data.latestRun.filesParsed}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Symbols</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300">
                    {codeIntelQuery.data.latestRun.symbolCount}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Internal Edges</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-400">
                    {codeIntelQuery.data.internalEdgeCount}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Cycles</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                    {codeIntelQuery.data.latestRun.cycleCount}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Code intelligence has not completed for this repository yet. Click Analyze to run
                Tree-sitter parsing.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Security & Quality Summary Integration */}
      {repo.status === "COMPLETED" && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldAlert className="h-4 w-4 text-emerald-400" />
                  <span>Static Security &amp; Quality Analysis</span>
                </CardTitle>
                <CardDescription>
                  Semgrep SAST, secret detection, OSV.dev lockfile CVEs, and AST complexity metrics.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void triggerSecurityScanMutation.mutateAsync();
                  }}
                  disabled={
                    triggerSecurityScanMutation.isPending ||
                    isActiveSecurityScanStatus(securitySummaryQuery.data?.latestScan?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {securitySummaryQuery.data?.hasScan ? "Re-scan" : "Run Scan"}
                </Button>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/security?repoId=${repo.id}`}>Security Dashboard</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/code-quality?repoId=${repo.id}`}>Quality</Link>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {securitySummaryQuery.isLoading ? (
              <LoadingState label="Loading security scan summary..." />
            ) : securitySummaryQuery.data?.hasScan && securitySummaryQuery.data.latestScan ? (
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Scan Status</div>
                  <div className="mt-1">
                    <ScanStatusBadge status={securitySummaryQuery.data.latestScan.status} />
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Active Findings</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                    {securitySummaryQuery.data.openFindingsTotal}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Critical / High</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-red-300">
                    {securitySummaryQuery.data.severityCounts.CRITICAL +
                      securitySummaryQuery.data.severityCounts.HIGH}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Secrets</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-amber-300">
                    {securitySummaryQuery.data.categoryCounts.SECRET}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Deps CVEs</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-cyan-300">
                    {securitySummaryQuery.data.categoryCounts.DEPENDENCY_VULNERABILITY}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No security scan has been run yet. Click Run Scan to check for vulnerabilities,
                hardcoded secrets, and complexity hotspots.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* RAG Vector Indexing & Retrieval Summary */}
      {repo.status === "COMPLETED" && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="h-4 w-4 text-cyan-400" />
                  <span>RAG Vector Index &amp; Hybrid Search</span>
                </CardTitle>
                <CardDescription>
                  AST-aware source chunking, local 384-d MiniLM embeddings, and Qdrant retrieval.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void triggerRagMutation.mutateAsync();
                  }}
                  disabled={
                    triggerRagMutation.isPending ||
                    isActiveIndexingRunStatus(ragOverviewQuery.data?.latestRun?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {ragOverviewQuery.data?.hasIndex ? "Re-index" : "Build Index"}
                </Button>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/ai-assistant?repoId=${repo.id}`}>Search Code</Link>
                </Button>
                <Button asChild size="sm">
                  <Link href={`/repositories/${repo.id}/assistant`}>AI Assistant</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/repositories/${repo.id}/code-review`}>Code Review</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/repositories/${repo.id}/code-review?tab=impact`}>
                    Impact Analysis
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/repositories/${repo.id}/analytics`}>Analytics</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/reports?repoId=${repo.id}`}>Export Report</Link>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {ragOverviewQuery.isLoading ? (
              <LoadingState label="Loading RAG vector index status..." />
            ) : ragOverviewQuery.data?.hasIndex ? (
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Index Status</div>
                  <div className="mt-1">
                    <Badge
                      variant={
                        ragOverviewQuery.data.latestRun?.status === "COMPLETED"
                          ? "default"
                          : ragOverviewQuery.data.latestRun?.status === "FAILED"
                            ? "destructive"
                            : "cyan"
                      }
                    >
                      {ragOverviewQuery.data.latestRun?.status ?? "INDEXED"}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Indexed Chunks</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                    {ragOverviewQuery.data.embeddingIndex?.indexedChunkCount ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">
                    Skipped Unchanged
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-400">
                    {ragOverviewQuery.data.latestRun?.skippedUnchangedChunks ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Model</div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-cyan-300">
                    {ragOverviewQuery.data.embeddingIndex?.modelName ?? "Xenova/all-MiniLM-L6-v2"}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No RAG vector index built yet. Click Build Index to generate AST chunks and Qdrant
                vectors.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Language Distribution */}
      {languagesSorted.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <FolderTree className="h-4 w-4 text-cyan-400" />
              <span>Language Distribution</span>
            </CardTitle>
            <CardDescription>
              Discovered source languages excluding ignored directories, binaries, and lockfiles.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {languagesSorted.map(([language, stats]) => {
                const percentage =
                  repo.totalSourceSizeBytes > 0
                    ? Math.round((stats.sizeBytes / repo.totalSourceSizeBytes) * 100)
                    : 0;

                return (
                  <div
                    key={language}
                    className="rounded-md border border-border bg-[#070b12] px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{language}</span>
                      <span className="font-mono text-[11px] text-cyan-300">{percentage}%</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                      <span>{stats.fileCount} files</span>
                      <span>{formatBytes(stats.sizeBytes)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Paginated File Browser */}
      {repo.status === "COMPLETED" && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <FileCode2 className="h-4 w-4 text-emerald-400" />
                  <span>Discovered Files</span>
                </CardTitle>
                <CardDescription>
                  Metadata indexed in PostgreSQL (contents remain isolated on disk).
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Filter by relative path..."
                    className="pl-8 text-xs"
                  />
                </div>

                <select
                  aria-label="Filter by language"
                  value={selectedLanguage}
                  onChange={(e) => {
                    setSelectedLanguage(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-md border border-input bg-[#070b12] px-2.5 text-xs text-foreground"
                >
                  <option value="">All languages</option>
                  {languagesSorted.map(([language]) => (
                    <option key={language} value={language}>
                      {language}
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  variant={analyzableOnly ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setAnalyzableOnly((prev) => (prev === true ? undefined : true));
                    setPage(1);
                  }}
                >
                  Analyzable only
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {filesQuery.isLoading && <LoadingState label="Loading indexed files..." />}

            {filesQuery.isError && (
              <ErrorState
                title="Failed to load repository files"
                description={
                  filesQuery.error instanceof Error
                    ? filesQuery.error.message
                    : "Unable to query repository files."
                }
                onRetry={() => {
                  void filesQuery.refetch();
                }}
              />
            )}

            {filesQuery.data && filesQuery.data.items.length === 0 && (
              <EmptyState
                title="No matching files found"
                description="Try clearing your path search or language filter."
              />
            )}

            {filesQuery.data && filesQuery.data.items.length > 0 && (
              <>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-[#070b12] font-mono text-[11px] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2.5">Path</th>
                        <th className="px-3 py-2.5">Language</th>
                        <th className="px-3 py-2.5">Lines</th>
                        <th className="px-3 py-2.5">Size</th>
                        <th className="px-3 py-2.5">SHA-256</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filesQuery.data.items.map((file) => (
                        <tr key={file.id} className="hover:bg-secondary/40">
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-200">
                            <Link
                              href={`/code-intelligence?repoId=${repo.id}&fileId=${file.id}&tab=file`}
                              className="hover:text-emerald-300 hover:underline"
                            >
                              {file.relativePath}
                            </Link>
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant="secondary">{file.language}</Badge>
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                            {file.lineCount ?? "—"}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                            {formatBytes(file.sizeBytes)}
                          </td>
                          <td
                            className="px-3 py-2 font-mono text-[11px] text-muted-foreground"
                            title={file.sha256Hash}
                          >
                            {file.sha256Hash.slice(0, 12)}…
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              {file.isAnalyzable ? (
                                <Badge variant="default">Analyzable</Badge>
                              ) : (
                                <Badge variant="secondary">Skipped</Badge>
                              )}
                              {file.isGenerated && <Badge variant="warning">Generated</Badge>}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-mono text-[11px]">
                    Page {filesQuery.data.pagination.page} of{" "}
                    {Math.max(1, filesQuery.data.pagination.totalPages)} (
                    {filesQuery.data.pagination.totalItems} files)
                  </span>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prev
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={page >= filesQuery.data.pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
