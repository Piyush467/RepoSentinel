"use client";

import * as React from "react";
import Link from "next/link";
import type { GitHubPrReviewEvent } from "@reposentinel/shared";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileDiff,
  GitBranch,
  GitPullRequest,
  Link2Off,
  Loader2,
  Play,
  RefreshCw,
  Send,
  Settings2,
  XCircle,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  useAccessibleGitHubReposQuery,
  useCancelRepoPrAnalysisMutation,
  useConnectRepoGitHubMutation,
  useDisconnectRepoGitHubMutation,
  useGitHubOverviewQuery,
  usePreviewRepoPrPublishMutation,
  usePublishRepoPrAnalysisMutation,
  useRepoGitHubLinkQuery,
  useRepoPullRequestDetailQuery,
  useRepoPullRequestsQuery,
  useSyncRepoGitHubMutation,
  useTriggerRepoPrAnalysisMutation,
  useUpdateRepoGitHubAutomationMutation,
} from "@/hooks/use-github";
import { useRepositoryDetailQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

const PR_EVENTS: readonly GitHubPrReviewEvent[] = [
  "opened",
  "synchronize",
  "reopened",
  "ready_for_review",
];

function severityBadgeVariant(severity: string): "destructive" | "warning" | "cyan" | "secondary" {
  switch (severity) {
    case "CRITICAL":
    case "HIGH":
      return "destructive";
    case "MEDIUM":
      return "warning";
    case "LOW":
      return "cyan";
    default:
      return "secondary";
  }
}

export function RepositoryPullRequestsView({ repositoryId }: { repositoryId: string }) {
  const repoQuery = useRepositoryDetailQuery(repositoryId);
  const overviewQuery = useGitHubOverviewQuery();
  const linkQuery = useRepoGitHubLinkQuery(repositoryId);

  const isConnectedAccount = Boolean(
    overviewQuery.data?.connection && overviewQuery.data.connection.status === "ACTIVE",
  );
  const accessibleReposQuery = useAccessibleGitHubReposQuery(isConnectedAccount && !linkQuery.data);

  const link = linkQuery.data ?? null;
  const [prStateFilter, setPrStateFilter] = React.useState<"open" | "closed" | "all">("open");
  const prsQuery = useRepoPullRequestsQuery(repositoryId, {
    state: prStateFilter,
    enabled: Boolean(link),
  });

  const [selectedPrNumber, setSelectedPrNumber] = React.useState<number | null>(null);
  const effectiveSelectedPrNumber = selectedPrNumber ?? prsQuery.data?.items[0]?.prNumber ?? null;
  const prDetailQuery = useRepoPullRequestDetailQuery(repositoryId, effectiveSelectedPrNumber);

  const connectMutation = useConnectRepoGitHubMutation(repositoryId);
  const syncMutation = useSyncRepoGitHubMutation(repositoryId);
  const automationMutation = useUpdateRepoGitHubAutomationMutation(repositoryId);
  const disconnectLinkMutation = useDisconnectRepoGitHubMutation(repositoryId);
  const triggerAnalysisMutation = useTriggerRepoPrAnalysisMutation(repositoryId);
  const cancelAnalysisMutation = useCancelRepoPrAnalysisMutation(repositoryId);
  const previewPublishMutation = usePreviewRepoPrPublishMutation(repositoryId);
  const publishMutation = usePublishRepoPrAnalysisMutation(repositoryId);

  const [manualOwner, setManualOwner] = React.useState("");
  const [manualRepo, setManualRepo] = React.useState("");
  const [selectedAccessibleFullName, setSelectedAccessibleFullName] = React.useState("");

  const [automationDraft, setAutomationDraft] = React.useState<{
    autoReviewEnabled?: boolean;
    dryRunOnly?: boolean;
    autoPublishEnabled?: boolean;
    reviewOnEvents?: GitHubPrReviewEvent[];
  }>({});
  const autoReviewEnabled =
    automationDraft.autoReviewEnabled ?? link?.automation.autoReviewEnabled ?? false;
  const dryRunOnly = automationDraft.dryRunOnly ?? link?.automation.dryRunOnly ?? true;
  const autoPublishEnabled = dryRunOnly
    ? false
    : (automationDraft.autoPublishEnabled ?? link?.automation.autoPublishEnabled ?? false);
  const reviewEvents = automationDraft.reviewOnEvents ??
    link?.automation.reviewOnEvents ?? ["opened", "synchronize", "reopened"];

  const [deselectedFindingIds, setDeselectedFindingIds] = React.useState<string[]>([]);
  const [confirmPublishChecked, setConfirmPublishChecked] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<"files" | "findings">("findings");
  const [bannerError, setBannerError] = React.useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = React.useState<string | null>(null);

  const latestAnalysis = prDetailQuery.data?.analyses[0] ?? null;
  const selectedFindingIds = React.useMemo(
    () =>
      (latestAnalysis?.mappedComments ?? [])
        .map((c) => c.findingId)
        .filter((id) => !deselectedFindingIds.includes(id)),
    [latestAnalysis, deselectedFindingIds],
  );

  async function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBannerError(null);
    setBannerNotice(null);

    try {
      const accessibleMatch = accessibleReposQuery.data?.items.find(
        (r) => r.fullName === selectedAccessibleFullName,
      );
      if (accessibleMatch) {
        await connectMutation.mutateAsync({
          githubOwner: accessibleMatch.githubOwner,
          githubRepo: accessibleMatch.githubRepo,
          installationId: accessibleMatch.installationId ?? undefined,
        });
        setBannerNotice(`Linked repository to ${accessibleMatch.fullName}.`);
        return;
      }

      if (!manualOwner.trim() || !manualRepo.trim()) {
        setBannerError("Select an accessible repository or enter owner and repository name.");
        return;
      }
      await connectMutation.mutateAsync({
        githubOwner: manualOwner.trim(),
        githubRepo: manualRepo.trim(),
      });
      setBannerNotice(`Linked repository to ${manualOwner.trim()}/${manualRepo.trim()}.`);
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to connect GitHub repository.",
      );
    }
  }

  async function handleSaveAutomation() {
    setBannerError(null);
    setBannerNotice(null);
    try {
      await automationMutation.mutateAsync({
        autoReviewEnabled,
        dryRunOnly,
        autoPublishEnabled: dryRunOnly ? false : autoPublishEnabled,
        reviewOnEvents: reviewEvents,
      });
      setAutomationDraft({});
      setBannerNotice("Updated PR review automation policy.");
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to update automation settings.",
      );
    }
  }

  async function handlePublishReview() {
    if (!effectiveSelectedPrNumber || !latestAnalysis || !confirmPublishChecked) return;
    setBannerError(null);
    setBannerNotice(null);
    try {
      const updated = await publishMutation.mutateAsync({
        prNumber: effectiveSelectedPrNumber,
        analysisId: latestAnalysis.id,
        selectedFindingIds,
      });
      setConfirmPublishChecked(false);
      setBannerNotice(
        `Published PR review to GitHub (Review ID: ${updated.publishedReviewId ?? "created"}).`,
      );
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to publish PR review to GitHub.",
      );
    }
  }

  async function handleSyncMetadata() {
    setBannerError(null);
    setBannerNotice(null);
    try {
      const updated = await syncMutation.mutateAsync(false);
      setBannerNotice(`Synchronized GitHub metadata for ${updated.fullName}.`);
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to sync GitHub repository metadata.",
      );
    }
  }

  async function handleDisconnectLink() {
    setBannerError(null);
    setBannerNotice(null);
    try {
      await disconnectLinkMutation.mutateAsync();
      setBannerNotice("Unlinked GitHub repository integration.");
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to unlink GitHub repository.",
      );
    }
  }

  async function handleTriggerAnalysis(prNumber: number) {
    setBannerError(null);
    setBannerNotice(null);
    try {
      await triggerAnalysisMutation.mutateAsync(prNumber);
      setBannerNotice(`Queued AI review for PR #${prNumber}.`);
    } catch (err) {
      setBannerError(err instanceof ApiClientError ? err.message : "Failed to trigger PR review.");
    }
  }

  async function handleCancelAnalysis(prNumber: number, analysisId: string) {
    setBannerError(null);
    setBannerNotice(null);
    try {
      await cancelAnalysisMutation.mutateAsync({ prNumber, analysisId });
      setBannerNotice("Cancelled PR analysis run.");
    } catch (err) {
      setBannerError(err instanceof ApiClientError ? err.message : "Failed to cancel PR analysis.");
    }
  }

  async function handleRefreshPreview(prNumber: number, analysisId: string) {
    setBannerError(null);
    setBannerNotice(null);
    try {
      await previewPublishMutation.mutateAsync({ prNumber, analysisId });
    } catch (err) {
      setBannerError(
        err instanceof ApiClientError ? err.message : "Failed to refresh live PR publish preview.",
      );
    }
  }

  if (repoQuery.isLoading || linkQuery.isLoading) {
    return <LoadingState label="Loading repository GitHub integration..." />;
  }

  if (repoQuery.isError) {
    return <ErrorState title="Unable to load repository" description={repoQuery.error.message} />;
  }

  const repo = repoQuery.data;
  if (!repo) {
    return <EmptyState title="Repository not found" description="No repository matched this ID." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href={`/repositories/${repo.id}`}
            className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to {repo.name}
          </Link>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <GitPullRequest className="h-5 w-5 text-cyan-400" />
            <span>GitHub Integration & Pull Request Reviews</span>
          </h2>
          <p className="font-mono text-xs text-muted-foreground">
            Repository: {repo.fullName} · Default branch: {repo.defaultBranch}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">
              <Settings2 className="h-3.5 w-3.5" />
              GitHub Account Settings
            </Link>
          </Button>
          {link && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSyncMetadata()}
                disabled={syncMutation.isPending}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncMutation.isPending ? "animate-spin" : ""}`}
                />
                Sync Metadata
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDisconnectLink()}
                disabled={disconnectLinkMutation.isPending}
              >
                <Link2Off className="h-3.5 w-3.5 text-red-400" />
                Unlink GitHub
              </Button>
            </>
          )}
        </div>
      </div>

      {bannerError && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{bannerError}</span>
        </div>
      )}

      {bannerNotice && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{bannerNotice}</span>
        </div>
      )}

      {!link ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold">Connect a GitHub Repository</CardTitle>
            <CardDescription>
              Link this RepoSentinel repository to an accessible GitHub repository to synchronize
              branches, list pull requests, and preview AI PR reviews.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isConnectedAccount && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                Connect your GitHub account on the{" "}
                <Link href="/settings" className="underline">
                  Settings page
                </Link>{" "}
                before linking private repositories or GitHub App installations.
              </div>
            )}

            <form onSubmit={(e) => void handleConnectSubmit(e)} className="space-y-3">
              {accessibleReposQuery.data && accessibleReposQuery.data.items.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Accessible GitHub Repositories
                  </label>
                  <select
                    className="w-full rounded-md border border-border bg-[#070b12] px-3 py-2 text-xs text-foreground"
                    value={selectedAccessibleFullName}
                    onChange={(e) => setSelectedAccessibleFullName(e.target.value)}
                  >
                    <option value="">-- Select a repository or enter manually below --</option>
                    {accessibleReposQuery.data.items.map((item) => (
                      <option key={item.githubRepoId} value={item.fullName}>
                        {item.fullName} ({item.defaultBranch})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">GitHub Owner</label>
                  <Input
                    placeholder="e.g., octocat"
                    value={manualOwner}
                    onChange={(e) => setManualOwner(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Repository Name</label>
                  <Input
                    placeholder="e.g., hello-world"
                    value={manualRepo}
                    onChange={(e) => setManualRepo(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" size="sm" disabled={connectMutation.isPending}>
                <GitBranch className="h-3.5 w-3.5" />
                Connect GitHub Repository
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Sync Status & Branches */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm font-semibold">
                  <span>Connected Repository Sync</span>
                  <a
                    href={link.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs text-cyan-300 hover:underline"
                  >
                    {link.fullName}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="default">{link.syncStatus}</Badge>
                  <Badge variant="secondary">Branch: {link.defaultBranch}</Badge>
                  {link.lastSyncedCommitSha && (
                    <Badge variant="secondary" className="font-mono">
                      {link.lastSyncedCommitSha.slice(0, 7)}
                    </Badge>
                  )}
                </div>
                {link.branches.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {link.branches.slice(0, 8).map((b) => (
                      <Badge key={b.name} variant="secondary" className="font-mono text-[10px]">
                        {b.name} ({b.sha.slice(0, 7)})
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Automation Policy */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">
                  PR Automation & Safety Policy
                </CardTitle>
                <CardDescription>
                  Automated PR execution never commits changes, merges PRs, or executes repository
                  code.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoReviewEnabled}
                      onChange={(e) =>
                        setAutomationDraft((prev) => ({
                          ...prev,
                          autoReviewEnabled: e.target.checked,
                        }))
                      }
                    />
                    <span>Auto-analyze webhook PR events</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={dryRunOnly}
                      onChange={(e) =>
                        setAutomationDraft((prev) => ({
                          ...prev,
                          dryRunOnly: e.target.checked,
                          ...(e.target.checked ? { autoPublishEnabled: false } : {}),
                        }))
                      }
                    />
                    <span>Dry-run preview mode only (require explicit publish)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={autoPublishEnabled}
                      disabled={dryRunOnly}
                      onChange={(e) =>
                        setAutomationDraft((prev) => ({
                          ...prev,
                          autoPublishEnabled: e.target.checked,
                        }))
                      }
                    />
                    <span className={dryRunOnly ? "text-muted-foreground" : ""}>
                      Auto-publish mapped comments
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-[11px] text-muted-foreground">Events:</span>
                  {PR_EVENTS.map((ev) => (
                    <label key={ev} className="flex items-center gap-1 font-mono text-[11px]">
                      <input
                        type="checkbox"
                        checked={reviewEvents.includes(ev)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAutomationDraft((prev) => ({
                              ...prev,
                              reviewOnEvents: Array.from(new Set([...reviewEvents, ev])),
                            }));
                          } else if (reviewEvents.length > 1) {
                            setAutomationDraft((prev) => ({
                              ...prev,
                              reviewOnEvents: reviewEvents.filter((item) => item !== ev),
                            }));
                          }
                        }}
                      />
                      <span>{ev}</span>
                    </label>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleSaveAutomation()}
                    disabled={automationMutation.isPending}
                  >
                    Save Policy
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Pull Request List */}
            <Card className="lg:col-span-4">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold">Pull Requests</CardTitle>
                  <div className="flex gap-1">
                    {(["open", "closed", "all"] as const).map((st) => (
                      <Button
                        key={st}
                        type="button"
                        size="sm"
                        variant={prStateFilter === st ? "default" : "ghost"}
                        onClick={() => setPrStateFilter(st)}
                        className="h-7 px-2 text-[11px] uppercase"
                      >
                        {st}
                      </Button>
                    ))}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {prsQuery.isLoading ? (
                  <LoadingState label="Loading pull requests..." />
                ) : prsQuery.isError ? (
                  <ErrorState title="Unable to load PRs" description={prsQuery.error.message} />
                ) : prsQuery.data && prsQuery.data.items.length > 0 ? (
                  prsQuery.data.items.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => {
                        setSelectedPrNumber(pr.prNumber);
                        setDeselectedFindingIds([]);
                        setConfirmPublishChecked(false);
                      }}
                      className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                        effectiveSelectedPrNumber === pr.prNumber
                          ? "border-cyan-500/60 bg-cyan-500/10"
                          : "border-border bg-[#070b12] hover:border-border/80"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-cyan-300">
                          #{pr.prNumber}
                        </span>
                        <Badge variant={pr.state === "OPEN" ? "default" : "secondary"}>
                          {pr.state}
                        </Badge>
                      </div>
                      <div className="mt-1 line-clamp-2 text-xs font-medium text-foreground">
                        {pr.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground">
                        <span>
                          {pr.headBranch} → {pr.baseBranch}
                        </span>
                        {pr.latestAnalysis && (
                          <Badge variant="secondary" className="text-[10px]">
                            {pr.latestAnalysis.status}
                          </Badge>
                        )}
                      </div>
                    </button>
                  ))
                ) : (
                  <EmptyState
                    title="No pull requests"
                    description={`No ${prStateFilter} pull requests found for ${link.fullName}.`}
                  />
                )}
              </CardContent>
            </Card>

            {/* PR Detail, Changed Files, Findings & Publish Preview */}
            <Card className="lg:col-span-8">
              <CardHeader className="pb-3">
                {prDetailQuery.data ? (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        #{prDetailQuery.data.pullRequest.prNumber}:{" "}
                        {prDetailQuery.data.pullRequest.title}
                      </CardTitle>
                      <CardDescription className="font-mono text-[11px]">
                        @{prDetailQuery.data.pullRequest.authorLogin} · HEAD{" "}
                        {prDetailQuery.data.pullRequest.headSha.slice(0, 7)} ·{" "}
                        {prDetailQuery.data.files.length} changed files
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          void handleTriggerAnalysis(prDetailQuery.data!.pullRequest.prNumber)
                        }
                        disabled={triggerAnalysisMutation.isPending}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Run AI PR Review
                      </Button>
                      {latestAnalysis &&
                        (latestAnalysis.status === "QUEUED" ||
                          latestAnalysis.status === "RUNNING") && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void handleCancelAnalysis(
                                prDetailQuery.data!.pullRequest.prNumber,
                                latestAnalysis.id,
                              )
                            }
                          >
                            <XCircle className="h-3.5 w-3.5 text-red-400" />
                            Cancel
                          </Button>
                        )}
                    </div>
                  </div>
                ) : (
                  <CardTitle className="text-sm font-semibold">Select a Pull Request</CardTitle>
                )}
              </CardHeader>

              <CardContent className="space-y-4">
                {prDetailQuery.isLoading ? (
                  <LoadingState label="Loading pull request files and analysis history..." />
                ) : !prDetailQuery.data ? (
                  <div className="text-xs text-muted-foreground">
                    Choose a pull request on the left to inspect changed files, AI findings, and
                    dry-run GitHub review publishing.
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2 border-b border-border pb-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={activeTab === "findings" ? "default" : "ghost"}
                        onClick={() => setActiveTab("findings")}
                      >
                        Findings & Publish ({latestAnalysis?.mappedComments.length ?? 0})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={activeTab === "files" ? "default" : "ghost"}
                        onClick={() => setActiveTab("files")}
                      >
                        <FileDiff className="h-3.5 w-3.5" />
                        Changed Files ({prDetailQuery.data.files.length})
                      </Button>
                    </div>

                    {activeTab === "files" ? (
                      <div className="space-y-3">
                        {prDetailQuery.data.files.map((file) => (
                          <div
                            key={file.id}
                            className="space-y-2 rounded-md border border-border bg-[#070b12] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs text-foreground">
                                {file.filename}
                              </span>
                              <div className="flex items-center gap-2 font-mono text-[10px]">
                                <Badge variant="secondary">{file.status}</Badge>
                                <span className="text-emerald-400">+{file.additions}</span>
                                <span className="text-red-400">-{file.deletions}</span>
                              </div>
                            </div>
                            {file.patchText && (
                              <pre className="max-h-60 overflow-auto rounded border border-border/70 bg-black/40 p-2 font-mono text-[11px] text-slate-300">
                                {file.patchText}
                              </pre>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : latestAnalysis ? (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-[#070b12] px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge>{latestAnalysis.status}</Badge>
                            <Badge variant="cyan">{latestAnalysis.publishStatus}</Badge>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              Revision {latestAnalysis.headSha.slice(0, 7)} ·{" "}
                              {latestAnalysis.mappedFindingsCount} mapped ·{" "}
                              {latestAnalysis.rejectedFindingsCount} unmapped excluded
                            </span>
                          </div>
                          {(latestAnalysis.status === "QUEUED" ||
                            latestAnalysis.status === "RUNNING") && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-300">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Running Part 9 AI Review...
                            </span>
                          )}
                        </div>

                        {latestAnalysis.errorMessage && (
                          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                            {latestAnalysis.errorMessage}
                          </div>
                        )}

                        {latestAnalysis.mappedComments.length > 0 && (
                          <div className="space-y-2.5">
                            {latestAnalysis.mappedComments.map((comment) => {
                              const checked = selectedFindingIds.includes(comment.findingId);
                              return (
                                <div
                                  key={comment.findingId}
                                  className="space-y-1.5 rounded-md border border-border bg-[#070b12] p-3 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="flex items-center gap-2 font-medium text-foreground">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={latestAnalysis.publishStatus === "PUBLISHED"}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setDeselectedFindingIds((prev) =>
                                              prev.filter((id) => id !== comment.findingId),
                                            );
                                          } else {
                                            setDeselectedFindingIds((prev) =>
                                              Array.from(new Set([...prev, comment.findingId])),
                                            );
                                          }
                                        }}
                                      />
                                      <span>{comment.title}</span>
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                      <Badge variant={severityBadgeVariant(comment.severity)}>
                                        {comment.severity}
                                      </Badge>
                                      <Badge variant="secondary" className="font-mono text-[10px]">
                                        {comment.path}:L{comment.line}
                                      </Badge>
                                    </div>
                                  </div>
                                  <p className="text-muted-foreground">{comment.explanation}</p>
                                  <div className="rounded border border-border/60 bg-black/30 px-2.5 py-1.5 text-[11px] text-slate-200">
                                    <span className="font-semibold text-cyan-300">
                                      Recommended Fix:{" "}
                                    </span>
                                    {comment.recommendedFix}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {latestAnalysis.rejectedFindings.length > 0 && (
                          <div className="rounded-md border border-border bg-[#070b12] px-3 py-2 text-[11px] text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              Unmapped Findings Guard ({latestAnalysis.rejectedFindings.length}):
                            </span>{" "}
                            Excluded findings outside the PR diff hunks so GitHub inline comments
                            never reference invalid or unchanged lines.
                          </div>
                        )}

                        {latestAnalysis.status === "COMPLETED" && (
                          <div className="space-y-3 rounded-md border border-border bg-[#070b12] p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="text-xs font-semibold text-foreground">
                                GitHub Review Dry-Run Preview & Explicit Publish
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  void handleRefreshPreview(
                                    prDetailQuery.data!.pullRequest.prNumber,
                                    latestAnalysis.id,
                                  )
                                }
                                disabled={previewPublishMutation.isPending}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Refresh Live Preview
                              </Button>
                            </div>

                            {latestAnalysis.publishPreview && (
                              <div className="space-y-2 text-xs">
                                {latestAnalysis.publishPreview.stale && (
                                  <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-red-200">
                                    {latestAnalysis.publishPreview.staleReason}
                                  </div>
                                )}
                                <pre className="whitespace-pre-wrap rounded border border-border/60 bg-black/30 p-2 font-mono text-[11px] text-slate-300">
                                  {latestAnalysis.publishPreview.summaryMarkdown}
                                </pre>
                              </div>
                            )}

                            {latestAnalysis.publishStatus !== "PUBLISHED" && (
                              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                <label className="flex items-center gap-2 text-xs text-foreground">
                                  <input
                                    type="checkbox"
                                    checked={confirmPublishChecked}
                                    onChange={(e) => setConfirmPublishChecked(e.target.checked)}
                                  />
                                  <span>
                                    I confirm publishing {selectedFindingIds.length} diff-verified
                                    comments to GitHub PR #{prDetailQuery.data.pullRequest.prNumber}
                                  </span>
                                </label>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={
                                    !confirmPublishChecked ||
                                    Boolean(latestAnalysis.publishPreview?.stale) ||
                                    publishMutation.isPending
                                  }
                                  onClick={() => void handlePublishReview()}
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  Publish Review to GitHub
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <EmptyState
                        title="No PR review runs yet"
                        description="Click Run AI PR Review above to execute a bounded Part 9 review across this PR's changed files."
                      />
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
