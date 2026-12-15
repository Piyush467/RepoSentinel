"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { IngestionStatus } from "@reposentinel/shared";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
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
import { Skeleton } from "@/components/ui/skeleton";
import { TickStrip } from "@/components/brand/tick-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Stat } from "@/components/layout/stat";
import { languageFill } from "@/lib/severity";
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
import { formatBytes, IngestionStatusBadge, SourceTypeBadge } from "./status-badge";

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

const STEP_LABELS: Record<IngestionStatus, string> = {
  PENDING: "Queued",
  DOWNLOADING: "Downloading",
  EXTRACTING: "Unpacking",
  INDEXING_FILES: "Reading files",
  COMPLETED: "Ready",
  FAILED: "Failed",
};

function sentence(value: string): string {
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function AnalysisRow({
  icon,
  title,
  status,
  description,
  loading,
  empty,
  stats,
  actions,
}: {
  icon: React.ReactNode;
  title: string;
  status: React.ReactNode;
  description: string;
  loading: boolean;
  empty: string;
  stats: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div className="py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-3">
          <span className="mt-0.5 text-primary">{icon}</span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{title}</h2>
              {status}
            </div>
            <p className="text-[13px] text-muted-foreground">{description}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
      </div>
      <div className="mt-4 sm:pl-8">
        {loading ? (
          <Skeleton className="h-12 w-full max-w-md" />
        ) : stats ? (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{stats}</dl>
        ) : (
          <p className="text-[13px] text-muted-foreground">{empty}</p>
        )}
      </div>
    </div>
  );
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
  const isReady = repo.status === "COMPLETED";
  const codeRun = codeIntelQuery.data?.hasAnalysis ? codeIntelQuery.data.latestRun : null;
  const security = securitySummaryQuery.data?.hasScan ? securitySummaryQuery.data : null;
  const index = ragOverviewQuery.data?.hasIndex ? ragOverviewQuery.data : null;

  return (
    <div className="animate-rise mx-auto max-w-5xl space-y-10">
      <div>
        <Link
          href="/repositories"
          className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Repositories
        </Link>
        <PageHeader
          title={repo.name}
          description={repo.description}
          meta={
            <>
              <IngestionStatusBadge status={repo.status} />
              <SourceTypeBadge sourceType={repo.sourceType} />
              <span className="font-mono text-xs text-muted-foreground">
                {repo.fullName} · {repo.defaultBranch}
                {repo.commitSha ? ` · ${repo.commitSha.slice(0, 10)}` : ""}
              </span>
            </>
          }
          actions={
            <>
              {isReady && (
                <Button asChild>
                  <Link href={`/repositories/${repo.id}/assistant`}>
                    <Sparkles className="h-4 w-4" />
                    Ask this repository
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Refresh"
                title="Refresh"
                onClick={() => {
                  void detailQuery.refetch();
                  if (isReady) void filesQuery.refetch();
                }}
                disabled={detailQuery.isFetching || filesQuery.isFetching}
              >
                <RefreshCw
                  className={`h-4 w-4 ${
                    detailQuery.isFetching || filesQuery.isFetching ? "animate-spin" : ""
                  }`}
                />
              </Button>
              {repo.githubUrl && (
                <Button asChild variant="outline" size="icon">
                  <a
                    href={repo.githubUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open on GitHub"
                    title="Open on GitHub"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </Button>
              )}
              {confirmDelete ? (
                <div className="flex items-center gap-2 rounded-xl bg-danger/8 py-1 pr-1 pl-3">
                  <span className="text-[13px] font-medium text-danger">Delete for good?</span>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => void handleDelete()}
                    disabled={deleteMutation.isPending}
                  >
                    Delete
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmDelete(false)}
                    disabled={deleteMutation.isPending}
                  >
                    Keep
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Delete repository"
                  title="Delete repository"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </>
          }
        />
      </div>

      {actionError && (
        <ErrorState
          title="That didn't work"
          description={actionError}
          onRetry={() => setActionError(null)}
        />
      )}

      {!isReady && repo.status !== "FAILED" && (
        <section aria-label="Import progress" className="rounded-2xl bg-subtle p-5">
          <p className="text-sm font-semibold">Reading your repository…</p>
          <ol className="mt-4 flex gap-2">
            {activeSteps.map((step) => {
              const stepIdx = PIPELINE_STEPS.indexOf(step);
              return (
                <li key={step} className="min-w-0 flex-1">
                  <span
                    className={`block h-1.5 rounded-full ${
                      stepIdx <= currentStepIndex ? "bg-primary" : "bg-border"
                    } ${stepIdx === currentStepIndex ? "animate-pulse" : ""}`}
                  />
                  <span className="mt-2 block truncate text-xs text-muted-foreground">
                    {STEP_LABELS[step]}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {repo.status === "FAILED" && (
        <div className="flex flex-col gap-3 rounded-2xl border border-danger/25 bg-danger/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
            <div className="text-[13px]">
              <p className="text-sm font-semibold text-danger">Import failed</p>
              <p className="mt-1">
                {repo.errorMessage || "An unexpected error occurred while importing."}
              </p>
              {repo.sourceType === "ZIP" && (
                <p className="mt-1 text-muted-foreground">
                  Uploaded ZIP files are deleted after processing. Upload the archive again from the
                  Repositories page.
                </p>
              )}
            </div>
          </div>
          {repo.sourceType === "GITHUB" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleRetry()}
              disabled={retryMutation.isPending}
              className="shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {retryMutation.isPending ? "Retrying…" : "Retry import"}
            </Button>
          )}
        </div>
      )}

      {languagesSorted.length > 0 && (
        <section aria-label="What is in this repository">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Files" value={repo.totalFiles.toLocaleString()} />
            <Stat label="Readable source files" value={repo.eligibleFiles.toLocaleString()} />
            <Stat label="Folders" value={repo.directoryCount.toLocaleString()} />
            <Stat label="Size" value={formatBytes(repo.repositorySizeBytes)} />
          </dl>
          <TickStrip
            className="mt-6"
            ticks={96}
            legend={false}
            segments={languagesSorted.map(([language, stats], i) => ({
              label: language,
              value: stats.sizeBytes,
              color: languageFill(i),
            }))}
          />
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            {languagesSorted.map(([language, stats], i) => (
              <li key={language} className="flex items-center gap-1.5">
                <span className={`h-2.5 w-1 rounded-full ${languageFill(i)}`} />
                <span className="font-medium">{language}</span>
                <span className="text-muted-foreground tabular-nums">
                  {stats.fileCount} {stats.fileCount === 1 ? "file" : "files"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isReady && (
        <section aria-label="Analysis" className="divide-y divide-border border-y border-border">
          <AnalysisRow
            icon={<Network className="h-5 w-5" />}
            title="Code map"
            status={
              codeRun ? (
                <Badge
                  variant={
                    codeRun.status === "COMPLETED"
                      ? "default"
                      : codeRun.status === "FAILED"
                        ? "destructive"
                        : codeRun.status === "PARTIAL"
                          ? "warning"
                          : "cyan"
                  }
                >
                  {codeRun.status === "PARTIAL" ? "Partly complete" : sentence(codeRun.status)}
                </Badge>
              ) : null
            }
            description="How functions, classes and files connect."
            loading={codeIntelQuery.isLoading}
            empty="Not mapped yet."
            stats={
              codeRun && (
                <>
                  <Stat label="Files parsed" value={codeRun.filesParsed.toLocaleString()} />
                  <Stat label="Symbols" value={codeRun.symbolCount.toLocaleString()} />
                  <Stat
                    label="Internal links"
                    value={(codeIntelQuery.data?.internalEdgeCount ?? 0).toLocaleString()}
                  />
                  <Stat label="Import cycles" value={codeRun.cycleCount.toLocaleString()} />
                </>
              )
            }
            actions={
              <>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/code-intelligence?repoId=${repo.id}`}>Open map</Link>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void triggerCodeIntelMutation.mutateAsync()}
                  disabled={
                    triggerCodeIntelMutation.isPending ||
                    isActiveCodeIntelligenceStatus(codeIntelQuery.data?.latestRun?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {codeRun ? "Run again" : "Map code"}
                </Button>
              </>
            }
          />

          <AnalysisRow
            icon={<ShieldAlert className="h-5 w-5" />}
            title="Security and quality"
            status={
              security?.latestScan ? <ScanStatusBadge status={security.latestScan.status} /> : null
            }
            description="Secrets, risky code, vulnerable packages and complexity."
            loading={securitySummaryQuery.isLoading}
            empty="Not scanned yet."
            stats={
              security && (
                <>
                  <Stat label="Open findings" value={security.openFindingsTotal.toLocaleString()} />
                  <Stat
                    label="Critical or high"
                    tone="text-danger"
                    value={(
                      security.severityCounts.CRITICAL + security.severityCounts.HIGH
                    ).toLocaleString()}
                  />
                  <Stat label="Secrets" value={security.categoryCounts.SECRET.toLocaleString()} />
                  <Stat
                    label="Vulnerable packages"
                    value={security.categoryCounts.DEPENDENCY_VULNERABILITY.toLocaleString()}
                  />
                </>
              )
            }
            actions={
              <>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/security?repoId=${repo.id}`}>View findings</Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/code-quality?repoId=${repo.id}`}>Quality</Link>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void triggerSecurityScanMutation.mutateAsync()}
                  disabled={
                    triggerSecurityScanMutation.isPending ||
                    isActiveSecurityScanStatus(securitySummaryQuery.data?.latestScan?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {security ? "Scan again" : "Scan"}
                </Button>
              </>
            }
          />

          <AnalysisRow
            icon={<Search className="h-5 w-5" />}
            title="Search index"
            status={
              index?.latestRun ? (
                <Badge
                  variant={
                    index.latestRun.status === "COMPLETED"
                      ? "default"
                      : index.latestRun.status === "FAILED"
                        ? "destructive"
                        : "cyan"
                  }
                >
                  {index.latestRun.status === "COMPLETED"
                    ? "Ready"
                    : sentence(index.latestRun.status)}
                </Badge>
              ) : null
            }
            description="Powers code search and answers with citations."
            loading={ragOverviewQuery.isLoading}
            empty="Not built yet. Build it to search and ask questions."
            stats={
              index && (
                <Stat
                  label="Searchable passages"
                  value={(index.embeddingIndex?.indexedChunkCount ?? 0).toLocaleString()}
                />
              )
            }
            actions={
              <>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/ai-assistant?repoId=${repo.id}`}>Search code</Link>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void triggerRagMutation.mutateAsync()}
                  disabled={
                    triggerRagMutation.isPending ||
                    isActiveIndexingRunStatus(ragOverviewQuery.data?.latestRun?.status)
                  }
                >
                  <Play className="h-3.5 w-3.5" />
                  {index ? "Rebuild" : "Build index"}
                </Button>
              </>
            }
          />
        </section>
      )}

      {isReady && (
        <nav
          aria-label="More tools"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[
            ["AI review", "Findings and patches", `/repositories/${repo.id}/code-review`],
            [
              "Change impact",
              "What a change touches",
              `/repositories/${repo.id}/code-review?tab=impact`,
            ],
            ["Pull requests", "Review on GitHub", `/repositories/${repo.id}/pull-requests`],
            ["Analytics", "Trends and health", `/repositories/${repo.id}/analytics`],
            ["Export report", "PDF or CSV", `/reports?repoId=${repo.id}`],
          ].map(([label, hint, href]) => (
            <Link
              key={label}
              href={href!}
              className="group flex items-center justify-between rounded-2xl border border-border p-4 transition-colors hover:border-primary/40 hover:bg-subtle"
            >
              <span>
                <span className="block text-sm font-semibold">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
              <ArrowUpRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" />
            </Link>
          ))}
        </nav>
      )}

      {/* Paginated File Browser */}
      {repo.status === "COMPLETED" && (
        <section aria-labelledby="files-heading">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="files-heading" className="text-lg font-semibold">
              Files
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Filter by path…"
                  className="pl-9"
                />
              </div>

              <select
                aria-label="Filter by language"
                value={selectedLanguage}
                onChange={(e) => {
                  setSelectedLanguage(e.target.value);
                  setPage(1);
                }}
                className="h-10 rounded-[10px] border border-input bg-card px-3 text-[13px]"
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
                Source files only
              </Button>
            </div>
          </div>

          <div className="space-y-4">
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
                <div className="overflow-x-auto rounded-2xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-subtle text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Path</th>
                        <th className="px-4 py-3 font-semibold">Language</th>
                        <th className="px-4 py-3 font-semibold">Lines</th>
                        <th className="px-4 py-3 font-semibold">Size</th>

                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filesQuery.data.items.map((file) => (
                        <tr key={file.id} className="hover:bg-secondary/40">
                          <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                            <Link
                              href={`/code-intelligence?repoId=${repo.id}&fileId=${file.id}&tab=file`}
                              className="hover:text-primary hover:underline"
                            >
                              {file.relativePath}
                            </Link>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant="secondary">{file.language}</Badge>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                            {file.lineCount ?? "—"}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            {formatBytes(file.sizeBytes)}
                          </td>

                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-1.5">
                              {file.isAnalyzable ? (
                                <Badge variant="default">Readable</Badge>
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
                  <span className="text-xs">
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
          </div>
        </section>
      )}
    </div>
  );
}
