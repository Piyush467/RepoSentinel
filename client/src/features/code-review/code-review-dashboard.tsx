"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  CodeReviewScope,
  CodeReviewStatus,
  FindingSeverity,
  RefactorComplexityRisk,
  ReviewFindingCategory,
  ReviewFindingStatus,
} from "@reposentinel/shared";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Code2,
  FileCode2,
  GitBranch,
  History,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Wrench,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import { useRepositorySymbolsQuery } from "@/hooks/use-code-intelligence";
import {
  isActiveCodeReviewStatus,
  useCancelCodeReviewMutation,
  useCodeReviewDetailQuery,
  useCodeReviewsListQuery,
  useCreateCodeReviewMutation,
  useGeneratePatchMutation,
  useReviewFindingsQuery,
  useUpdateReviewFindingStatusMutation,
} from "@/hooks/use-code-review";
import {
  useRepositoriesQuery,
  useRepositoryDetailQuery,
  useRepositoryFilesQuery,
} from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";
import { ChangeImpactPanel } from "./change-impact-panel";
import { PatchViewerPanel } from "./patch-viewer-panel";

export type CodeReviewTab = "overview" | "findings" | "refactoring" | "patches" | "impact";

function ReviewStatusBadge({ status }: { status: CodeReviewStatus }) {
  switch (status) {
    case "COMPLETED":
      return <Badge variant="default">COMPLETED</Badge>;
    case "FAILED":
      return <Badge variant="destructive">FAILED</Badge>;
    case "CANCELLED":
      return <Badge variant="warning">CANCELLED</Badge>;
    case "RUNNING":
      return <Badge variant="cyan">RUNNING</Badge>;
    case "QUEUED":
      return <Badge variant="secondary">QUEUED</Badge>;
  }
}

function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  switch (severity) {
    case "CRITICAL":
    case "HIGH":
      return <Badge variant="destructive">{severity}</Badge>;
    case "MEDIUM":
      return <Badge variant="warning">{severity}</Badge>;
    case "LOW":
      return <Badge variant="cyan">{severity}</Badge>;
    case "INFO":
      return <Badge variant="secondary">{severity}</Badge>;
  }
}

function RiskBadge({ level, label }: { level: RefactorComplexityRisk; label: string }) {
  const variant = level === "HIGH" ? "destructive" : level === "MEDIUM" ? "warning" : "default";
  return (
    <Badge variant={variant}>
      {label}: {level}
    </Badge>
  );
}

const FINDING_CATEGORIES: ReviewFindingCategory[] = [
  "BUG",
  "SECURITY",
  "PERFORMANCE",
  "ERROR_HANDLING",
  "MAINTAINABILITY",
  "DUPLICATION",
  "ARCHITECTURE",
  "TYPE_SAFETY",
];

const SEVERITIES: FindingSeverity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
const FINDING_STATUSES: ReviewFindingStatus[] = ["OPEN", "ACCEPTED", "DISMISSED", "RESOLVED"];

export function CodeReviewDashboard({
  repositoryId: propRepoId,
  initialTab = "overview",
}: {
  repositoryId?: string;
  initialTab?: CodeReviewTab;
}) {
  const searchParams = useSearchParams();
  const queryRepoId = searchParams.get("repoId") ?? "";
  const queryTab = searchParams.get("tab") as CodeReviewTab | null;

  const repositoriesQuery = useRepositoriesQuery();
  const completedRepos = React.useMemo(
    () => (repositoriesQuery.data ?? []).filter((repo) => repo.status === "COMPLETED"),
    [repositoriesQuery.data],
  );

  const [selectedRepoId, setSelectedRepoId] = React.useState<string>(
    propRepoId ?? queryRepoId ?? "",
  );

  const activeRepoId = propRepoId ?? (selectedRepoId || queryRepoId || completedRepos[0]?.id || "");
  const repoQuery = useRepositoryDetailQuery(activeRepoId);

  const [activeTab, setActiveTab] = React.useState<CodeReviewTab>(queryTab ?? initialTab);
  const [selectedReviewId, setSelectedReviewId] = React.useState<string | null>(null);
  const [selectedPatchId, setSelectedPatchId] = React.useState<string | null>(null);

  // Scope launcher state
  const [scope, setScope] = React.useState<CodeReviewScope>("REPOSITORY");
  const [targetFileId, setTargetFileId] = React.useState<string>("");
  const [targetPath, setTargetPath] = React.useState<string>("");
  const [targetSymbolId, setTargetSymbolId] = React.useState<string>("");

  // Findings filters
  const [severityFilter, setSeverityFilter] = React.useState<FindingSeverity | "">("");
  const [categoryFilter, setCategoryFilter] = React.useState<ReviewFindingCategory | "">("");
  const [statusFilter, setStatusFilter] = React.useState<ReviewFindingStatus | "">("");
  const [searchFilter, setSearchFilter] = React.useState<string>("");

  const filesQuery = useRepositoryFilesQuery(
    activeRepoId,
    { page: 1, limit: 100, analyzableOnly: true },
    Boolean(activeRepoId) && (scope === "FILE" || scope === "DIRECTORY"),
  );
  const symbolsQuery = useRepositorySymbolsQuery(
    activeRepoId,
    { page: 1, limit: 100 },
    Boolean(activeRepoId) && scope === "SYMBOL",
  );

  const reviewsListQuery = useCodeReviewsListQuery(activeRepoId, { page: 1, limit: 20 });
  const reviews = React.useMemo(() => reviewsListQuery.data?.items ?? [], [reviewsListQuery.data]);

  const activeReviewId = React.useMemo(() => {
    if (reviews.length === 0) return null;
    if (selectedReviewId && reviews.some((r) => r.id === selectedReviewId)) {
      return selectedReviewId;
    }
    return reviews[0]?.id ?? null;
  }, [reviews, selectedReviewId]);

  const reviewDetailQuery = useCodeReviewDetailQuery(
    activeRepoId,
    activeReviewId,
    Boolean(activeRepoId) && Boolean(activeReviewId),
  );

  const filteredFindingsQuery = useReviewFindingsQuery(
    activeRepoId,
    activeReviewId,
    {
      page: 1,
      limit: 100,
      severity: severityFilter || undefined,
      category: categoryFilter || undefined,
      status: statusFilter || undefined,
      search: searchFilter.trim() || undefined,
    },
    Boolean(activeRepoId) && Boolean(activeReviewId) && activeTab === "findings",
  );

  const createReviewMutation = useCreateCodeReviewMutation(activeRepoId);
  const cancelReviewMutation = useCancelCodeReviewMutation(activeRepoId);
  const updateFindingStatusMutation = useUpdateReviewFindingStatusMutation(
    activeRepoId,
    activeReviewId ?? "",
  );
  const generatePatchMutation = useGeneratePatchMutation(activeRepoId, activeReviewId ?? "");

  const handleStartReview = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeRepoId) return;

    const created = await createReviewMutation.mutateAsync({
      scope,
      targetFileId: scope === "FILE" ? targetFileId : undefined,
      targetPath: scope === "DIRECTORY" ? targetPath.trim() : undefined,
      targetSymbolId: scope === "SYMBOL" ? targetSymbolId : undefined,
    });
    setSelectedReviewId(created.id);
    setActiveTab("overview");
  };

  const handleProposePatch = async (params: { findingId?: string; recommendationId?: string }) => {
    if (!activeReviewId) return;
    const patch = await generatePatchMutation.mutateAsync(params);
    setSelectedPatchId(patch.id);
    setActiveTab("patches");
  };

  const review = reviewDetailQuery.data?.review ?? null;
  const recommendations = reviewDetailQuery.data?.recommendations ?? [];
  const patches = reviewDetailQuery.data?.patches ?? [];
  const displayedFindings =
    filteredFindingsQuery.data?.items ?? reviewDetailQuery.data?.findings ?? [];

  if (!propRepoId && repositoriesQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading repositories for Code Review & Change Impact..." />
      </div>
    );
  }

  if (!activeRepoId) {
    return (
      <div className="mx-auto max-w-6xl space-y-5">
        <EmptyState
          icon={<Code2 className="h-5 w-5" />}
          title="No ready repositories found"
          description="Import and complete ingestion on a repository before running AI Code Review or Change Impact Analysis."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {propRepoId && (
              <Button asChild size="sm" variant="ghost" className="-ml-2 h-8">
                <Link href={`/repositories/${activeRepoId}`}>
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Repository
                </Link>
              </Button>
            )}
            <Badge variant="cyan" className="font-mono text-[10px]">
              PART 9 · CODE REVIEW & IMPACT
            </Badge>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            AI Code Review, Refactoring & Change Impact
          </h1>
          <p className="text-xs text-muted-foreground">
            {repoQuery.data?.fullName ??
              "Evidence-grounded review, proposal-only patches, and blast radius scoring"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!propRepoId && completedRepos.length > 0 && (
            <select
              aria-label="Select repository"
              value={activeRepoId}
              onChange={(e) => {
                setSelectedRepoId(e.target.value);
                setSelectedReviewId(null);
                setSelectedPatchId(null);
              }}
              className="h-9 rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
            >
              {completedRepos.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.fullName}
                </option>
              ))}
            </select>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link href="/code-review/analytics">Review Analytics</Link>
          </Button>
          <Button asChild size="sm" variant="secondary">
            <Link href={`/repositories/${activeRepoId}/assistant`}>
              <Bot className="h-3.5 w-3.5" />
              Assistant
            </Link>
          </Button>
        </div>
      </div>

      {/* Review Launcher & Scope Selector */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            Launch Bounded AI Code Review
          </CardTitle>
          <CardDescription className="text-xs">
            Every finding is verified against repository line numbers and static context. Patch
            proposals never modify files on disk.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => void handleStartReview(e)}
            className="grid grid-cols-1 gap-3 md:grid-cols-4"
          >
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="review-scope">
                Review Scope
              </label>
              <select
                id="review-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as CodeReviewScope)}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
              >
                <option value="REPOSITORY">Entire Repository</option>
                <option value="FILE">Selected File</option>
                <option value="DIRECTORY">Directory Path</option>
                <option value="SYMBOL">Specific Symbol</option>
              </select>
            </div>

            <div className="space-y-1 md:col-span-2">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="review-target">
                Target Scope Parameter
              </label>
              {scope === "REPOSITORY" && (
                <div className="flex h-9 items-center rounded-md border border-border bg-secondary/40 px-3 font-mono text-xs text-muted-foreground">
                  Bounded priority source batch across repository
                </div>
              )}
              {scope === "FILE" && (
                <select
                  id="review-target"
                  value={targetFileId}
                  onChange={(e) => setTargetFileId(e.target.value)}
                  required
                  className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
                >
                  <option value="">Choose file...</option>
                  {(filesQuery.data?.items ?? []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.relativePath}
                    </option>
                  ))}
                </select>
              )}
              {scope === "DIRECTORY" && (
                <Input
                  id="review-target"
                  placeholder="e.g., server/src/modules/auth"
                  value={targetPath}
                  onChange={(e) => setTargetPath(e.target.value)}
                  required
                  className="h-9 font-mono text-xs"
                />
              )}
              {scope === "SYMBOL" && (
                <select
                  id="review-target"
                  value={targetSymbolId}
                  onChange={(e) => setTargetSymbolId(e.target.value)}
                  required
                  className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground"
                >
                  <option value="">Choose symbol...</option>
                  {(symbolsQuery.data?.items ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.qualifiedName || s.name} ({s.relativePath}:L{s.startLine})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" disabled={createReviewMutation.isPending} className="w-full">
                <Play className="h-3.5 w-3.5" />
                {createReviewMutation.isPending ? "Queueing..." : "Start Review"}
              </Button>
            </div>
          </form>

          {createReviewMutation.error && (
            <p className="mt-2 text-xs text-red-400">
              {createReviewMutation.error instanceof ApiClientError
                ? createReviewMutation.error.message
                : "Failed to queue code review."}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {(
          [
            { id: "overview", label: "Review Overview", icon: History },
            {
              id: "findings",
              label: `Findings (${review?.findingsCount ?? 0})`,
              icon: ShieldAlert,
            },
            {
              id: "refactoring",
              label: `Refactoring (${review?.recommendationsCount ?? 0})`,
              icon: Wrench,
            },
            { id: "patches", label: `Patch Viewer (${patches.length})`, icon: Code2 },
            { id: "impact", label: "Change Impact Analysis", icon: GitBranch },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <Button
              key={tab.id}
              type="button"
              size="sm"
              variant={active ? "default" : "outline"}
              onClick={() => setActiveTab(tab.id)}
              className="gap-1.5 text-xs"
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </Button>
          );
        })}
      </div>

      {/* Main Content Area */}
      {activeTab === "impact" ? (
        <ChangeImpactPanel repositoryId={activeRepoId} />
      ) : reviewsListQuery.isLoading ? (
        <LoadingState label="Loading code review history..." />
      ) : reviewsListQuery.error ? (
        <ErrorState
          description={
            reviewsListQuery.error instanceof ApiClientError
              ? reviewsListQuery.error.message
              : "Could not load code reviews."
          }
          onRetry={() => void reviewsListQuery.refetch()}
        />
      ) : reviews.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-5 w-5" />}
          title="No AI code reviews run yet"
          description="Select a scope above and start your first bounded AI code review, or switch to Change Impact Analysis."
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* History Sidebar */}
          <Card className="lg:col-span-4 h-fit">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <History className="h-4 w-4 text-cyan-400" />
                Review History ({reviews.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="max-h-[34rem] space-y-2 overflow-auto">
              {reviews.map((item) => {
                const selected = item.id === activeReviewId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedReviewId(item.id);
                      setSelectedPatchId(null);
                    }}
                    className={`w-full rounded-md border p-3 text-left transition ${
                      selected
                        ? "border-cyan-500/60 bg-cyan-950/20"
                        : "border-border bg-background/50 hover:border-border/80 hover:bg-secondary/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {item.scope}
                      </Badge>
                      <ReviewStatusBadge status={item.status} />
                    </div>
                    <p className="mt-1.5 truncate font-mono text-xs text-foreground">
                      {item.targetSymbolName || item.targetPath || "Entire Repository"}
                    </p>
                    <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                      <span>
                        {item.findingsCount} findings · {item.recommendationsCount} refactors
                      </span>
                      <span>{formatRelativeDate(item.createdAt)}</span>
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Selected Review Workspace */}
          <div className="space-y-4 lg:col-span-8">
            {reviewDetailQuery.isLoading || !review ? (
              <LoadingState label="Loading review details..." />
            ) : activeTab === "overview" ? (
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        Review Summary · {review.scope}
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-xs">
                        Target: {review.targetSymbolName || review.targetPath || "Repository"}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      <ReviewStatusBadge status={review.status} />
                      {isActiveCodeReviewStatus(review.status) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={cancelReviewMutation.isPending}
                          onClick={() => cancelReviewMutation.mutate(review.id)}
                        >
                          <Square className="h-3 w-3" />
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  {isActiveCodeReviewStatus(review.status) && (
                    <div className="rounded-md border border-cyan-500/30 bg-cyan-950/20 p-3">
                      <div className="flex items-center justify-between font-mono text-cyan-300">
                        <span className="flex items-center gap-1.5">
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          Stage: {review.currentStage ?? "RUNNING"}
                        </span>
                        <span>{review.progress}%</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full bg-cyan-400 transition-all"
                          style={{ width: `${review.progress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {review.errorMessage && (
                    <div className="rounded-md border border-red-500/40 bg-red-950/20 p-3 text-red-200">
                      <AlertTriangle className="mb-1 inline h-3.5 w-3.5 text-red-400" />{" "}
                      {review.errorMessage}
                    </div>
                  )}

                  {review.summary && (
                    <div className="rounded-md border border-border bg-secondary/30 p-3 leading-relaxed text-foreground">
                      {review.summary}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {[
                      { label: "CRITICAL", count: review.criticalCount, cls: "text-red-400" },
                      { label: "HIGH", count: review.highCount, cls: "text-orange-400" },
                      { label: "MEDIUM", count: review.mediumCount, cls: "text-amber-300" },
                      { label: "LOW", count: review.lowCount, cls: "text-cyan-400" },
                      { label: "INFO", count: review.infoCount, cls: "text-muted-foreground" },
                    ].map((s) => (
                      <div key={s.label} className="rounded border border-border p-2.5 text-center">
                        <div className={`font-mono text-lg font-bold ${s.cls}`}>{s.count}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {Object.keys(review.categoryCounts).length > 0 && (
                    <div>
                      <div className="mb-2 font-mono text-[11px] text-muted-foreground">
                        Category Distribution
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(review.categoryCounts).map(([cat, count]) => (
                          <Badge key={cat} variant="secondary" className="font-mono text-xs">
                            {cat}: {count}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 rounded border border-border/70 bg-background/50 p-3 font-mono text-[11px] sm:grid-cols-4">
                    <div>
                      <span className="text-muted-foreground">Files Reviewed</span>
                      <div className="mt-0.5 text-foreground">{review.filesReviewed}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Provider / Model</span>
                      <div className="mt-0.5 truncate text-foreground">
                        {review.provider ? `${review.provider} · ${review.model ?? ""}` : "—"}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Tokens</span>
                      <div className="mt-0.5 text-foreground">
                        {review.totalTokens !== null ? review.totalTokens.toLocaleString() : "N/A"}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Duration</span>
                      <div className="mt-0.5 text-foreground">
                        {review.durationMs !== null ? `${review.durationMs} ms` : "—"}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : activeTab === "findings" ? (
              <div className="space-y-4">
                <Card>
                  <CardContent className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-4">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        placeholder="Search findings..."
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <select
                      aria-label="Filter by severity"
                      value={severityFilter}
                      onChange={(e) => setSeverityFilter(e.target.value as FindingSeverity | "")}
                      className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
                    >
                      <option value="">All severities</option>
                      {SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by category"
                      value={categoryFilter}
                      onChange={(e) =>
                        setCategoryFilter(e.target.value as ReviewFindingCategory | "")
                      }
                      className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
                    >
                      <option value="">All categories</option>
                      {FINDING_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as ReviewFindingStatus | "")}
                      className="h-8 rounded-md border border-border bg-background px-2 font-mono text-xs"
                    >
                      <option value="">All statuses</option>
                      {FINDING_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </CardContent>
                </Card>

                {generatePatchMutation.error && (
                  <p className="text-xs text-red-400">
                    {generatePatchMutation.error instanceof ApiClientError
                      ? generatePatchMutation.error.message
                      : "Failed to generate patch proposal."}
                  </p>
                )}

                {displayedFindings.length === 0 ? (
                  <EmptyState
                    icon={<CheckCircle2 className="h-5 w-5" />}
                    title="No findings match this view"
                    description={
                      review.findingsCount === 0
                        ? "This review completed with zero verified findings in the reviewed scope."
                        : "Adjust severity, category, status, or search filters to view findings."
                    }
                  />
                ) : (
                  displayedFindings.map((finding) => (
                    <Card key={finding.id}>
                      <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <SeverityBadge severity={finding.severity} />
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {finding.category}
                              </Badge>
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {Math.round(finding.confidence * 100)}% conf
                              </Badge>
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {finding.status}
                              </Badge>
                            </div>
                            <CardTitle className="text-sm">{finding.title}</CardTitle>
                            <p className="font-mono text-xs text-cyan-400">
                              <FileCode2 className="mr-1 inline h-3.5 w-3.5" />
                              {finding.relativePath}:L{finding.startLine}-L{finding.endLine}
                              {finding.symbolName ? ` · ${finding.symbolName}` : ""}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              aria-label="Update finding status"
                              value={finding.status}
                              disabled={updateFindingStatusMutation.isPending}
                              onChange={(e) =>
                                updateFindingStatusMutation.mutate({
                                  findingId: finding.id,
                                  status: e.target.value as ReviewFindingStatus,
                                })
                              }
                              className="h-7 rounded border border-border bg-background px-2 font-mono text-[11px]"
                            >
                              {FINDING_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>

                            {finding.patchId ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-7 text-xs"
                                onClick={() => {
                                  setSelectedPatchId(finding.patchId);
                                  setActiveTab("patches");
                                }}
                              >
                                View Patch
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                className="h-7 text-xs"
                                disabled={generatePatchMutation.isPending}
                                onClick={() => void handleProposePatch({ findingId: finding.id })}
                              >
                                <Code2 className="h-3 w-3" />
                                Propose Safe Patch
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-2.5 text-xs">
                        <p className="leading-relaxed text-foreground">{finding.explanation}</p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="rounded border border-border/70 bg-secondary/20 p-2.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              WHY IT MATTERS
                            </span>
                            <p className="mt-1 text-foreground">{finding.whyItMatters}</p>
                          </div>
                          <div className="rounded border border-border/70 bg-secondary/20 p-2.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              RECOMMENDED FIX
                            </span>
                            <p className="mt-1 text-foreground">{finding.recommendedFix}</p>
                          </div>
                        </div>

                        {finding.evidenceRefs.length > 0 && (
                          <div className="space-y-1">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              VERIFIED EVIDENCE
                            </span>
                            {finding.evidenceRefs.map((ref, idx) => (
                              <div
                                key={idx}
                                className="rounded border border-border/60 bg-background p-2 font-mono text-[11px]"
                              >
                                <div className="text-cyan-300">
                                  {ref.relativePath}:L{ref.startLine}-L{ref.endLine}
                                </div>
                                {ref.snippetExcerpt && (
                                  <pre className="mt-1 whitespace-pre-wrap text-muted-foreground">
                                    {ref.snippetExcerpt}
                                  </pre>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            ) : activeTab === "refactoring" ? (
              <div className="space-y-4">
                {recommendations.length === 0 ? (
                  <EmptyState
                    icon={<Wrench className="h-5 w-5" />}
                    title="No refactoring recommendations"
                    description="No unnecessary refactorings were flagged for the reviewed code scope."
                  />
                ) : (
                  recommendations.map((rec) => (
                    <Card key={rec.id}>
                      <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <RiskBadge level={rec.estimatedComplexity} label="COMPLEXITY" />
                              <RiskBadge level={rec.riskLevel} label="RISK" />
                            </div>
                            <CardTitle className="text-sm">{rec.title}</CardTitle>
                            <p className="font-mono text-xs text-cyan-400">
                              <Layers className="mr-1 inline h-3.5 w-3.5" />
                              {rec.relativePath}:L{rec.startLine}-L{rec.endLine}
                            </p>
                          </div>

                          {rec.patchId ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 text-xs"
                              onClick={() => {
                                setSelectedPatchId(rec.patchId);
                                setActiveTab("patches");
                              }}
                            >
                              View Patch
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="h-7 text-xs"
                              disabled={generatePatchMutation.isPending}
                              onClick={() => void handleProposePatch({ recommendationId: rec.id })}
                            >
                              <Code2 className="h-3 w-3" />
                              Propose Safe Patch
                            </Button>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-2.5 text-xs">
                        <p className="text-foreground">{rec.problemDescription}</p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="rounded border border-border/70 bg-secondary/20 p-2.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              EXPECTED BENEFIT
                            </span>
                            <p className="mt-1 text-foreground">{rec.expectedBenefit}</p>
                          </div>
                          <div className="rounded border border-border/70 bg-secondary/20 p-2.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              PROPOSED SOLUTION
                            </span>
                            <p className="mt-1 text-foreground">{rec.proposedSolution}</p>
                          </div>
                        </div>
                        {(rec.affectedFiles.length > 0 || rec.affectedSymbols.length > 0) && (
                          <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-muted-foreground">
                            {rec.affectedFiles.map((f) => (
                              <Badge key={f} variant="secondary">
                                file: {f}
                              </Badge>
                            ))}
                            {rec.affectedSymbols.map((s) => (
                              <Badge key={s} variant="secondary">
                                symbol: {s}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))
                )}
              </div>
            ) : (
              <PatchViewerPanel
                repositoryId={activeRepoId}
                patches={patches}
                selectedPatchId={selectedPatchId}
                onSelectPatch={setSelectedPatchId}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
