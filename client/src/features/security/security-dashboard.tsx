"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  ScanFindingItem,
} from "@reposentinel/shared";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  History,
  KeyRound,
  PackageOpen,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import {
  isActiveSecurityScanStatus,
  useRepositoryFindingsQuery,
  useRepositoryScansQuery,
  useSecuritySummaryQuery,
  useTriggerSecurityScanMutation,
  useUpdateFindingStatusMutation,
} from "@/hooks/use-security-analysis";
import { ApiClientError } from "@/lib/api-client";
import { FindingDetailPanel } from "./finding-detail-panel";
import {
  CategoryBadge,
  FindingStatusBadge,
  ScanStatusBadge,
  ScannerStageBadge,
  SeverityBadge,
} from "./security-badges";

type SecurityTab = "all" | "security" | "secrets" | "vulnerabilities" | "history";

const CATEGORY_FOR_TAB: Readonly<Partial<Record<SecurityTab, FindingCategory>>> = {
  security: "SECURITY",
  secrets: "SECRET",
  vulnerabilities: "DEPENDENCY_VULNERABILITY",
};

export function SecurityDashboard() {
  const searchParams = useSearchParams();
  const initialRepoId = searchParams.get("repoId") ?? "";

  const reposQuery = useRepositoriesQuery();
  const completedRepos = React.useMemo(
    () => (reposQuery.data ?? []).filter((repo) => repo.status === "COMPLETED"),
    [reposQuery.data],
  );

  const [manualRepoId, setManualRepoId] = React.useState<string>(initialRepoId);
  const selectedRepoId = manualRepoId || completedRepos[0]?.id || "";

  const [activeTab, setActiveTab] = React.useState<SecurityTab>("all");
  const [page, setPage] = React.useState(1);
  const [severityFilter, setSeverityFilter] = React.useState<FindingSeverity | "">("");
  const [statusFilter, setStatusFilter] = React.useState<FindingStatus | "">("");
  const [searchInput, setSearchInput] = React.useState("");
  const [selectedFindingId, setSelectedFindingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const summaryQuery = useSecuritySummaryQuery(selectedRepoId, Boolean(selectedRepoId));
  const scansQuery = useRepositoryScansQuery(
    selectedRepoId,
    Boolean(selectedRepoId) && activeTab === "history",
  );
  const categoryFilter = CATEGORY_FOR_TAB[activeTab];

  const findingsQuery = useRepositoryFindingsQuery(
    selectedRepoId,
    {
      page,
      limit: 20,
      category: categoryFilter,
      severity: severityFilter || undefined,
      status: statusFilter || undefined,
      search: searchInput.trim() || undefined,
    },
    Boolean(selectedRepoId) && activeTab !== "history" && Boolean(summaryQuery.data?.hasScan),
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
        err instanceof ApiClientError ? err.message : "Failed to enqueue static security scan.",
      );
    }
  };

  const handleStatusChange = async (findingId: string, status: FindingStatus) => {
    setActionError(null);
    try {
      await updateStatusMutation.mutateAsync({ findingId, status });
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to update finding triage status.",
      );
    }
  };

  if (reposQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading ingested repositories for static security scanning..." />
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
      <div className="mx-auto max-w-6xl space-y-4">
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" />}
          title="No ready repositories available"
          description="Upload a ZIP archive or import a public GitHub repository first to run Semgrep, secret detection, and OSV vulnerability scans."
          badge={
            <Button asChild size="sm">
              <Link href="/repositories">Go to Repositories</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const summary = summaryQuery.data;
  const latestScan = summary?.latestScan ?? null;
  const isScanning = isActiveSecurityScanStatus(latestScan?.status);
  const scannerErrors = latestScan ? Object.entries(latestScan.scannerErrors) : [];

  const findingItems: ScanFindingItem[] = findingsQuery.data?.items ?? [];
  const selectedFinding =
    findingItems.find((item) => item.id === selectedFindingId) ?? findingItems[0] ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header Control Bar */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Target Repository
              </div>
              <select
                aria-label="Select repository for security analysis"
                value={selectedRepoId}
                onChange={(e) => {
                  setManualRepoId(e.target.value);
                  setPage(1);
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
                Latest Scan Status
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <ScanStatusBadge status={latestScan?.status} />
                {latestScan && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {latestScan.progress}% · {latestScan.currentStage ?? "Completed"}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href={`/code-quality?repoId=${encodeURIComponent(selectedRepoId)}`}>
                Code Quality View
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void summaryQuery.refetch()}
              disabled={summaryQuery.isFetching}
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
              {isScanning
                ? "Scanning..."
                : latestScan
                  ? "Re-run Security Scan"
                  : "Run Security Scan"}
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

      {summaryQuery.isLoading ? (
        <LoadingState label="Loading repository security telemetry..." />
      ) : summaryQuery.isError ? (
        <ErrorState
          title="Unable to load security summary"
          description={summaryQuery.error.message}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : !summary?.hasScan ? (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No security scan run yet"
          description="Trigger a static analysis scan to run Semgrep rules, masked secret detection, OSV.dev lockfile CVE scanning, and AST code-quality metrics."
          badge={
            <Button
              type="button"
              size="sm"
              disabled={triggerMutation.isPending}
              onClick={() => void handleRunScan()}
            >
              <Play className="h-3.5 w-3.5" />
              Run First Security Scan
            </Button>
          }
        />
      ) : (
        <>
          {/* Live Progress Bar & Per-Scanner Status */}
          {latestScan && (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <ScannerStageBadge label="Semgrep" status={latestScan.semgrepStatus} />
                    <ScannerStageBadge label="Secrets" status={latestScan.secretsStatus} />
                    <ScannerStageBadge label="OSV" status={latestScan.osvStatus} />
                    <ScannerStageBadge label="Quality" status={latestScan.qualityStatus} />
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {latestScan.dependenciesScanned} lockfile deps checked
                  </span>
                </div>

                {isScanning && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${latestScan.progress}%` }}
                    />
                  </div>
                )}

                {scannerErrors.length > 0 && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <div className="font-semibold">Scanner Notices / Partial Coverage</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 font-mono text-[11px]">
                      {scannerErrors.map(([tool, msg]) => (
                        <li key={tool}>
                          {tool}: {msg}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Severity & Health Overview */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs">Active Findings</CardDescription>
                <CardTitle className="text-2xl font-mono">{summary.openFindingsTotal}</CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Open ({summary.statusCounts.OPEN}) · Confirmed ({summary.statusCounts.CONFIRMED})
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="text-xs text-red-300">Critical / High</CardDescription>
                <CardTitle className="text-2xl font-mono text-red-300">
                  {summary.severityCounts.CRITICAL + summary.severityCounts.HIGH}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                {summary.severityCounts.CRITICAL} critical · {summary.severityCounts.HIGH} high
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs">
                  <ShieldAlert className="h-3.5 w-3.5 text-cyan-400" />
                  Static Security
                </CardDescription>
                <CardTitle className="text-2xl font-mono">
                  {summary.categoryCounts.SECURITY}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">Semgrep SAST</CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs">
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  Secrets
                </CardDescription>
                <CardTitle className="text-2xl font-mono">
                  {summary.categoryCounts.SECRET}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                Masked credentials
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5 text-xs">
                  <PackageOpen className="h-3.5 w-3.5 text-emerald-400" />
                  Dependency CVEs
                </CardDescription>
                <CardTitle className="text-2xl font-mono">
                  {summary.categoryCounts.DEPENDENCY_VULNERABILITY}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-[11px] text-muted-foreground">
                OSV.dev advisories
              </CardContent>
            </Card>
          </div>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
            {(
              [
                { id: "all", label: "All Findings" },
                { id: "security", label: "Security Rules" },
                { id: "secrets", label: "Secrets" },
                { id: "vulnerabilities", label: "Dependency CVEs" },
                { id: "history", label: "Scan History" },
              ] as Array<{ id: SecurityTab; label: string }>
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={activeTab === tab.id ? "default" : "ghost"}
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
              >
                {tab.id === "history" && <History className="h-3.5 w-3.5" />}
                {tab.label}
              </Button>
            ))}
          </div>

          {activeTab === "history" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Repository Scan History</CardTitle>
                <CardDescription className="text-xs">
                  Recent static analysis runs, scanner stage statuses, and finding totals.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {scansQuery.isLoading ? (
                  <LoadingState label="Loading scan history..." />
                ) : (scansQuery.data ?? []).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No scans recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {(scansQuery.data ?? []).map((scan) => (
                      <div
                        key={scan.id}
                        className="flex flex-col gap-2 rounded-md border border-border bg-[#070b12] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <ScanStatusBadge status={scan.status} />
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {formatRelativeDate(scan.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <ScannerStageBadge label="Semgrep" status={scan.semgrepStatus} />
                            <ScannerStageBadge label="Secrets" status={scan.secretsStatus} />
                            <ScannerStageBadge label="OSV" status={scan.osvStatus} />
                            <ScannerStageBadge label="Quality" status={scan.qualityStatus} />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300">
                          <span>Total: {scan.totalFindings}</span>
                          <span className="text-red-300">Crit: {scan.criticalCount}</span>
                          <span className="text-amber-300">High: {scan.highCount}</span>
                          <span>Med: {scan.mediumCount}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                {/* Filter Bar */}
                <Card>
                  <CardContent className="flex flex-wrap items-center gap-2 p-3">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={searchInput}
                        onChange={(e) => {
                          setSearchInput(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Search rule, title, or file path..."
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <select
                      aria-label="Filter findings by severity"
                      value={severityFilter}
                      onChange={(e) => {
                        setSeverityFilter(e.target.value as FindingSeverity | "");
                        setPage(1);
                      }}
                      className="h-8 rounded-md border border-input bg-[#070b12] px-2 text-xs text-foreground"
                    >
                      <option value="">All Severities</option>
                      <option value="CRITICAL">Critical</option>
                      <option value="HIGH">High</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="LOW">Low</option>
                      <option value="INFO">Info</option>
                    </select>
                    <select
                      aria-label="Filter findings by status"
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value as FindingStatus | "");
                        setPage(1);
                      }}
                      className="h-8 rounded-md border border-input bg-[#070b12] px-2 text-xs text-foreground"
                    >
                      <option value="">All Statuses</option>
                      <option value="OPEN">Open</option>
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="FIXED">Fixed</option>
                      <option value="IGNORED">Ignored</option>
                    </select>
                  </CardContent>
                </Card>

                {/* Findings List */}
                <Card>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm">Findings</CardTitle>
                      {findingsQuery.data && (
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {findingsQuery.data.pagination.totalItems} matched
                        </Badge>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {findingsQuery.isLoading ? (
                      <LoadingState label="Querying normalized repository findings..." />
                    ) : findingItems.length === 0 ? (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        No findings match the current filters.
                      </p>
                    ) : (
                      findingItems.map((finding) => {
                        const isSelected = selectedFinding?.id === finding.id;
                        return (
                          <button
                            key={finding.id}
                            type="button"
                            onClick={() => setSelectedFindingId(finding.id)}
                            className={`w-full rounded-md border p-3 text-left transition-colors ${
                              isSelected
                                ? "border-emerald-500/50 bg-emerald-500/5"
                                : "border-border bg-[#070b12] hover:bg-secondary/40"
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <SeverityBadge severity={finding.severity} />
                              <CategoryBadge category={finding.category} />
                              <FindingStatusBadge status={finding.status} />
                              <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                                {finding.tool}
                              </span>
                            </div>
                            <div className="mt-1.5 text-xs font-medium text-foreground">
                              {finding.title}
                            </div>
                            <div className="mt-1 font-mono text-[11px] text-cyan-300 truncate">
                              {finding.relativePath}:{finding.startLine}
                            </div>
                          </button>
                        );
                      })
                    )}

                    {findingsQuery.data && findingsQuery.data.pagination.totalPages > 1 && (
                      <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                        <span className="font-mono text-muted-foreground">
                          Page {findingsQuery.data.pagination.page} of{" "}
                          {findingsQuery.data.pagination.totalPages}
                        </span>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={page >= findingsQuery.data.pagination.totalPages}
                            onClick={() => setPage((p) => p + 1)}
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="lg:col-span-5">
                <FindingDetailPanel
                  finding={selectedFinding}
                  isUpdating={updateStatusMutation.isPending}
                  onChangeStatus={(findingId, status) => void handleStatusChange(findingId, status)}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
