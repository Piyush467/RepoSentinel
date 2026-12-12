"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  CodeIntelligenceStatus,
  DependencyResolutionStatus,
  SymbolKind,
} from "@reposentinel/shared";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Code2,
  FolderGit2,
  GitBranch,
  Loader2,
  Network,
  Play,
  RefreshCw,
  Search,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  isActiveCodeIntelligenceStatus,
  useCodeIntelligenceSummaryQuery,
  useRepositoryCircularDependenciesQuery,
  useRepositoryDependenciesQuery,
  useRepositoryDependencyGraphQuery,
  useRepositorySymbolsQuery,
  useTriggerCodeIntelligenceMutation,
} from "@/hooks/use-code-intelligence";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";
import { FileInspectorPanel } from "./file-inspector-panel";

const DynamicDependencyGraphCanvas = dynamic(
  () => import("./dependency-graph-canvas").then((mod) => mod.DependencyGraphCanvas),
  {
    ssr: false,
    loading: () => <LoadingState label="Initializing interactive dependency graph..." />,
  },
);

type ExplorerTab = "overview" | "symbols" | "graph" | "cycles" | "file";

const ALL_SYMBOL_KINDS: readonly SymbolKind[] = [
  "FUNCTION",
  "ARROW_FUNCTION",
  "CLASS",
  "METHOD",
  "CONSTRUCTOR",
  "INTERFACE",
  "TYPE_ALIAS",
  "ENUM",
  "VARIABLE",
  "EXPORT",
  "IMPORT",
];

function StatusPill({ status }: { status?: CodeIntelligenceStatus | null }) {
  if (!status) {
    return <Badge variant="secondary">NOT ANALYZED</Badge>;
  }
  if (status === "COMPLETED") {
    return <Badge variant="default">COMPLETED</Badge>;
  }
  if (status === "PARTIAL") {
    return <Badge variant="warning">PARTIAL</Badge>;
  }
  if (status === "FAILED") {
    return <Badge variant="destructive">FAILED</Badge>;
  }
  return (
    <Badge variant="cyan">
      <Loader2 className="h-3 w-3 animate-spin" />
      {status}
    </Badge>
  );
}

export function CodeIntelligenceDashboard() {
  const searchParams = useSearchParams();
  const initialRepoId = searchParams.get("repoId") ?? "";
  const initialFileId = searchParams.get("fileId");
  const initialTab = (searchParams.get("tab") as ExplorerTab | null) ?? null;

  const reposQuery = useRepositoriesQuery();
  const completedRepos = React.useMemo(
    () => (reposQuery.data ?? []).filter((repo) => repo.status === "COMPLETED"),
    [reposQuery.data],
  );

  const [manualRepoId, setManualRepoId] = React.useState<string>(initialRepoId);
  const selectedRepoId = manualRepoId || completedRepos[0]?.id || "";
  const [activeTab, setActiveTab] = React.useState<ExplorerTab>(
    initialFileId ? "file" : (initialTab ?? "overview"),
  );
  const [selectedFileId, setSelectedFileId] = React.useState<string | null>(initialFileId);
  const [triggerError, setTriggerError] = React.useState<string | null>(null);

  // Symbol explorer filters
  const [symbolPage, setSymbolPage] = React.useState(1);
  const [symbolSearch, setSymbolSearch] = React.useState("");
  const [symbolLanguage, setSymbolLanguage] = React.useState("");
  const [symbolKind, setSymbolKind] = React.useState<SymbolKind | "">("");
  const [exportedOnly, setExportedOnly] = React.useState<boolean | undefined>(undefined);

  // Graph & Dependencies filters
  const [graphSearch, setGraphSearch] = React.useState("");
  const [depPage, setDepPage] = React.useState(1);
  const [depStatusFilter, setDepStatusFilter] = React.useState<DependencyResolutionStatus | "">("");
  const [depSearch, setDepSearch] = React.useState("");

  const summaryQuery = useCodeIntelligenceSummaryQuery(selectedRepoId, Boolean(selectedRepoId));
  const triggerMutation = useTriggerCodeIntelligenceMutation(selectedRepoId);

  const hasResults = Boolean(
    summaryQuery.data?.hasAnalysis &&
    summaryQuery.data.latestRun &&
    (summaryQuery.data.latestRun.status === "COMPLETED" ||
      summaryQuery.data.latestRun.status === "PARTIAL"),
  );

  const symbolsQuery = useRepositorySymbolsQuery(
    selectedRepoId,
    {
      page: symbolPage,
      limit: 25,
      language: symbolLanguage || undefined,
      kind: symbolKind || undefined,
      exportedOnly,
      search: symbolSearch.trim() || undefined,
    },
    Boolean(selectedRepoId) && hasResults && activeTab === "symbols",
  );

  const graphQuery = useRepositoryDependencyGraphQuery(
    selectedRepoId,
    120,
    Boolean(selectedRepoId) && hasResults && activeTab === "graph",
  );

  const dependenciesQuery = useRepositoryDependenciesQuery(
    selectedRepoId,
    {
      page: depPage,
      limit: 25,
      resolutionStatus: depStatusFilter || undefined,
      search: depSearch.trim() || undefined,
    },
    Boolean(selectedRepoId) && hasResults && activeTab === "graph",
  );

  const cyclesQuery = useRepositoryCircularDependenciesQuery(
    selectedRepoId,
    Boolean(selectedRepoId) && hasResults && activeTab === "cycles",
  );

  const handleTriggerAnalysis = async () => {
    if (!selectedRepoId) return;
    setTriggerError(null);
    try {
      await triggerMutation.mutateAsync();
    } catch (err) {
      setTriggerError(
        err instanceof ApiClientError ? err.message : "Failed to start code intelligence run.",
      );
    }
  };

  const openFileInspector = (fileId: string, switchTab = false) => {
    setSelectedFileId(fileId);
    if (switchTab) {
      setActiveTab("file");
    }
  };

  if (reposQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading ingested repositories..." />
      </div>
    );
  }

  if (reposQuery.isError) {
    return (
      <div className="mx-auto max-w-4xl">
        <ErrorState
          title="Unable to load repositories"
          description={
            reposQuery.error instanceof Error
              ? reposQuery.error.message
              : "Failed to fetch repository list."
          }
          onRetry={() => {
            void reposQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (completedRepos.length === 0) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <EmptyState
          icon={<FolderGit2 className="h-5 w-5" />}
          title="No ingested repositories ready for Code Intelligence"
          description="Upload a ZIP archive or import a public GitHub repository first. Once ingestion completes, AST parsing, symbol extraction, and dependency graphs run automatically."
        />
        <div className="flex justify-center">
          <Button asChild>
            <Link href="/repositories">Go to Repositories</Link>
          </Button>
        </div>
      </div>
    );
  }

  const summary = summaryQuery.data;
  const latestRun = summary?.latestRun;
  const isAnalyzing = isActiveCodeIntelligenceStatus(latestRun?.status);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Control Header */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Target Repository
              </div>
              <select
                aria-label="Select repository for code intelligence"
                value={selectedRepoId}
                onChange={(e) => {
                  setManualRepoId(e.target.value);
                  setSelectedFileId(null);
                  setSymbolPage(1);
                  setDepPage(1);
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

            <div className="sm:pl-4">
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Analysis Status
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <StatusPill status={latestRun?.status} />
                {latestRun && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {latestRun.parserVersion}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void summaryQuery.refetch();
              }}
              disabled={summaryQuery.isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${summaryQuery.isFetching ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => {
                void handleTriggerAnalysis();
              }}
              disabled={!selectedRepoId || triggerMutation.isPending || isAnalyzing}
            >
              {triggerMutation.isPending || isAnalyzing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {isAnalyzing ? "Analyzing..." : "Queueing..."}
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  {summary?.hasAnalysis ? "Re-analyze Codebase" : "Run Code Intelligence"}
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {triggerError && (
        <ErrorState
          title="Unable to queue analysis"
          description={triggerError}
          onRetry={() => setTriggerError(null)}
        />
      )}

      {latestRun?.status === "PARTIAL" && (
        <div className="flex items-start gap-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Partial AST Parse:</strong> {latestRun.parseErrorCount} file(s) had syntax
            errors during Tree-sitter parsing. Valid declarations in remaining files were still
            indexed.
          </div>
        </div>
      )}

      {latestRun?.status === "FAILED" && (
        <ErrorState
          title="Code intelligence run failed"
          description={latestRun.errorMessage ?? "AST analysis failed unexpectedly."}
          onRetry={() => {
            void handleTriggerAnalysis();
          }}
        />
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Code intelligence views"
        className="flex flex-wrap gap-1.5 border-b border-border pb-3"
      >
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "symbols", label: "Symbol Explorer" },
            { id: "graph", label: "Dependency Graph" },
            { id: "cycles", label: "Circular Dependencies" },
            { id: "file", label: "File Detail" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              activeTab === tab.id
                ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                : "border border-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      {summaryQuery.isLoading ? (
        <LoadingState label="Loading code intelligence summary..." />
      ) : summaryQuery.isError || !summary ? (
        <ErrorState
          title="Failed to load code intelligence"
          description={
            summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : "Unable to query code intelligence summary."
          }
          onRetry={() => {
            void summaryQuery.refetch();
          }}
        />
      ) : !summary.hasAnalysis ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No code intelligence analysis yet"
          description="Click 'Run Code Intelligence' above to parse JavaScript, TypeScript, TSX, and Python files with Tree-sitter and build the module dependency graph."
        />
      ) : !hasResults && isAnalyzing ? (
        <LoadingState
          label={`Code intelligence pipeline is currently in stage: ${latestRun?.status ?? "PENDING"}...`}
        />
      ) : (
        <>
          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Files Parsed</CardDescription>
                    <CardTitle className="font-mono text-lg text-emerald-400">
                      {latestRun?.filesParsed ?? 0}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    {latestRun?.filesScanned ?? 0} scanned · {latestRun?.filesSkipped ?? 0} skipped
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Symbols</CardDescription>
                    <CardTitle className="font-mono text-lg text-cyan-300">
                      {latestRun?.symbolCount ?? 0}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    AST declarations
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Internal Edges</CardDescription>
                    <CardTitle className="font-mono text-lg text-foreground">
                      {summary.internalEdgeCount}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    {summary.totalModules} modules
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>External Imports</CardDescription>
                    <CardTitle className="font-mono text-lg text-foreground">
                      {summary.externalImportCount}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    Third-party / stdlib
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Unresolved</CardDescription>
                    <CardTitle className="font-mono text-lg text-amber-300">
                      {summary.unresolvedImportCount}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    {summary.unsupportedImportCount} unsupported
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Cycles</CardDescription>
                    <CardTitle
                      className={`font-mono text-lg ${
                        (latestRun?.cycleCount ?? 0) > 0 ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {latestRun?.cycleCount ?? 0}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="font-mono text-[10px] text-muted-foreground">
                    {summary.orphanFileCount} orphan files
                  </CardContent>
                </Card>
              </div>

              {/* Language Breakdown & Hubs */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold">Language Breakdown</CardTitle>
                    <CardDescription>Parsed Tree-sitter AST languages</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {summary.languageBreakdown.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No supported AST languages found.
                      </p>
                    ) : (
                      summary.languageBreakdown.map((item) => (
                        <div
                          key={item.language}
                          className="flex items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-foreground">{item.language}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {item.parsedFiles} files ·{" "}
                            <strong className="text-cyan-300">{item.symbolCount}</strong> symbols
                          </span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold">Most Incoming (Core)</CardTitle>
                    <CardDescription>Modules imported by the most internal files</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {summary.topIncomingFiles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No internal incoming edges.</p>
                    ) : (
                      summary.topIncomingFiles.slice(0, 6).map((mod) => (
                        <button
                          key={mod.fileId}
                          type="button"
                          onClick={() => openFileInspector(mod.fileId, true)}
                          className="flex w-full items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2 text-left text-xs hover:border-cyan-500/40 cursor-pointer"
                        >
                          <span className="truncate font-mono text-[11px] text-slate-200">
                            {mod.relativePath}
                          </span>
                          <Badge variant="cyan">{mod.incomingCount} in</Badge>
                        </button>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold">Most Outgoing</CardTitle>
                    <CardDescription>Modules importing the most internal files</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {summary.topOutgoingFiles.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No internal outgoing edges.</p>
                    ) : (
                      summary.topOutgoingFiles.slice(0, 6).map((mod) => (
                        <button
                          key={mod.fileId}
                          type="button"
                          onClick={() => openFileInspector(mod.fileId, true)}
                          className="flex w-full items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2 text-left text-xs hover:border-emerald-500/40 cursor-pointer"
                        >
                          <span className="truncate font-mono text-[11px] text-slate-200">
                            {mod.relativePath}
                          </span>
                          <Badge variant="default">{mod.outgoingCount} out</Badge>
                        </button>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 2: SYMBOL EXPLORER */}
          {activeTab === "symbols" && (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <Code2 className="h-4 w-4 text-emerald-400" />
                      <span>Symbol Explorer</span>
                    </CardTitle>
                    <CardDescription>
                      Click any symbol row to inspect its declaring file and impact graph.
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-52">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={symbolSearch}
                        onChange={(e) => {
                          setSymbolSearch(e.target.value);
                          setSymbolPage(1);
                        }}
                        placeholder="Search symbol name..."
                        className="pl-8 text-xs"
                      />
                    </div>

                    <select
                      aria-label="Filter symbols by language"
                      value={symbolLanguage}
                      onChange={(e) => {
                        setSymbolLanguage(e.target.value);
                        setSymbolPage(1);
                      }}
                      className="h-9 rounded-md border border-input bg-[#070b12] px-2.5 text-xs text-foreground"
                    >
                      <option value="">All languages</option>
                      <option value="TypeScript">TypeScript</option>
                      <option value="JavaScript">JavaScript</option>
                      <option value="Python">Python</option>
                    </select>

                    <select
                      aria-label="Filter symbols by kind"
                      value={symbolKind}
                      onChange={(e) => {
                        setSymbolKind(e.target.value as SymbolKind | "");
                        setSymbolPage(1);
                      }}
                      className="h-9 rounded-md border border-input bg-[#070b12] px-2.5 text-xs text-foreground"
                    >
                      <option value="">All kinds</option>
                      {ALL_SYMBOL_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {kind}
                        </option>
                      ))}
                    </select>

                    <Button
                      type="button"
                      size="sm"
                      variant={exportedOnly ? "default" : "outline"}
                      onClick={() => {
                        setExportedOnly((prev) => (prev === true ? undefined : true));
                        setSymbolPage(1);
                      }}
                    >
                      Exported only
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {symbolsQuery.isLoading ? (
                  <LoadingState label="Querying extracted symbols..." />
                ) : symbolsQuery.isError || !symbolsQuery.data ? (
                  <ErrorState
                    title="Failed to load symbols"
                    description={
                      symbolsQuery.error instanceof Error
                        ? symbolsQuery.error.message
                        : "Unable to query symbols."
                    }
                    onRetry={() => {
                      void symbolsQuery.refetch();
                    }}
                  />
                ) : symbolsQuery.data.items.length === 0 ? (
                  <EmptyState
                    title="No matching symbols"
                    description="Adjust your symbol filters or search query."
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-md border border-border">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-[#070b12] font-mono text-[11px] text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2.5">Qualified Name</th>
                            <th className="px-3 py-2.5">Kind</th>
                            <th className="px-3 py-2.5">Language</th>
                            <th className="px-3 py-2.5">Location</th>
                            <th className="px-3 py-2.5">Visibility</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {symbolsQuery.data.items.map((sym) => (
                            <tr
                              key={sym.id}
                              onClick={() => openFileInspector(sym.fileId, true)}
                              className="cursor-pointer hover:bg-secondary/50"
                            >
                              <td className="px-3 py-2">
                                <div className="font-mono text-[11px] font-medium text-emerald-300">
                                  {sym.qualifiedName}
                                </div>
                                {sym.signature && (
                                  <div className="max-w-md truncate font-mono text-[10px] text-muted-foreground">
                                    {sym.signature}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant="cyan">{sym.kind}</Badge>
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant="secondary">{sym.language}</Badge>
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                                {sym.relativePath}:{sym.startLine}:{sym.startColumn}
                              </td>
                              <td className="px-3 py-2">
                                {sym.exported ? (
                                  <Badge variant="default">
                                    {sym.isDefaultExport ? "default" : "exported"}
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary">internal</Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-mono text-[11px]">
                        Page {symbolsQuery.data.pagination.page} of{" "}
                        {Math.max(1, symbolsQuery.data.pagination.totalPages)} (
                        {symbolsQuery.data.pagination.totalItems} symbols)
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={symbolPage <= 1}
                          onClick={() => setSymbolPage((p) => Math.max(1, p - 1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          Prev
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={symbolPage >= symbolsQuery.data.pagination.totalPages}
                          onClick={() => setSymbolPage((p) => p + 1)}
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

          {/* TAB 3: DEPENDENCY GRAPH & EDGES */}
          {activeTab === "graph" && (
            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                        <Network className="h-4 w-4 text-cyan-400" />
                        <span>Directed Module Dependency Graph</span>
                      </CardTitle>
                      <CardDescription>
                        Direction: Source module → Imported module. Click any node to highlight
                        incoming (cyan) &amp; outgoing (emerald) edges and inspect file impact.
                      </CardDescription>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative w-56">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          value={graphSearch}
                          onChange={(e) => setGraphSearch(e.target.value)}
                          placeholder="Highlight module path..."
                          className="pl-8 text-xs"
                        />
                      </div>
                      {selectedFileId && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedFileId(null)}
                        >
                          Clear focus
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {graphQuery.isLoading ? (
                    <LoadingState label="Building dependency graph..." />
                  ) : graphQuery.isError || !graphQuery.data ? (
                    <ErrorState
                      title="Failed to load dependency graph"
                      description={
                        graphQuery.error instanceof Error
                          ? graphQuery.error.message
                          : "Unable to load graph."
                      }
                      onRetry={() => {
                        void graphQuery.refetch();
                      }}
                    />
                  ) : graphQuery.data.nodes.length === 0 ? (
                    <EmptyState
                      title="No modules in dependency graph"
                      description="No supported source modules were found for graph construction."
                    />
                  ) : (
                    <>
                      {graphQuery.data.truncated && (
                        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                          Graph truncated to top {graphQuery.data.nodes.length} of{" "}
                          {graphQuery.data.totalNodes} modules for interactive rendering
                          performance.
                        </div>
                      )}

                      <DynamicDependencyGraphCanvas
                        graph={graphQuery.data}
                        selectedFileId={selectedFileId}
                        searchQuery={graphSearch}
                        onSelectFile={(fileId) => openFileInspector(fileId, false)}
                      />

                      {selectedFileId && (
                        <FileInspectorPanel
                          repositoryId={selectedRepoId}
                          fileId={selectedFileId}
                          onSelectFile={(fileId) => openFileInspector(fileId, false)}
                        />
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Raw Dependency Records Table */}
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        Extracted Import &amp; Export Relationships
                      </CardTitle>
                      <CardDescription>
                        Includes internal resolved imports, external packages, and unresolved
                        specifiers.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={depSearch}
                        onChange={(e) => {
                          setDepSearch(e.target.value);
                          setDepPage(1);
                        }}
                        placeholder="Search path or specifier..."
                        className="w-52 text-xs"
                      />
                      <select
                        aria-label="Filter dependencies by resolution status"
                        value={depStatusFilter}
                        onChange={(e) => {
                          setDepStatusFilter(e.target.value as DependencyResolutionStatus | "");
                          setDepPage(1);
                        }}
                        className="h-9 rounded-md border border-input bg-[#070b12] px-2.5 text-xs text-foreground"
                      >
                        <option value="">All statuses</option>
                        <option value="INTERNAL_RESOLVED">INTERNAL_RESOLVED</option>
                        <option value="EXTERNAL_PACKAGE">EXTERNAL_PACKAGE</option>
                        <option value="UNRESOLVED">UNRESOLVED</option>
                        <option value="UNSUPPORTED">UNSUPPORTED</option>
                      </select>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {dependenciesQuery.isLoading ? (
                    <LoadingState label="Loading dependency records..." />
                  ) : dependenciesQuery.data && dependenciesQuery.data.items.length > 0 ? (
                    <>
                      <div className="overflow-x-auto rounded-md border border-border">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border bg-[#070b12] font-mono text-[11px] text-muted-foreground">
                            <tr>
                              <th className="px-3 py-2">Source File</th>
                              <th className="px-3 py-2">Specifier</th>
                              <th className="px-3 py-2">Target File</th>
                              <th className="px-3 py-2">Type</th>
                              <th className="px-3 py-2">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {dependenciesQuery.data.items.map((dep) => (
                              <tr key={dep.id} className="hover:bg-secondary/40">
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-200">
                                  <button
                                    type="button"
                                    onClick={() => openFileInspector(dep.sourceFileId, true)}
                                    className="hover:text-emerald-300 hover:underline cursor-pointer"
                                  >
                                    {dep.sourcePath}:{dep.startLine}
                                  </button>
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-cyan-300">
                                  {dep.rawSpecifier}
                                </td>
                                <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                                  {dep.targetFileId && dep.targetPath ? (
                                    <button
                                      type="button"
                                      onClick={() => openFileInspector(dep.targetFileId!, true)}
                                      className="text-emerald-300 hover:underline cursor-pointer"
                                    >
                                      {dep.targetPath}
                                    </button>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td className="px-3 py-2 font-mono text-[10px] text-muted-foreground">
                                  {dep.dependencyType}
                                </td>
                                <td className="px-3 py-2">
                                  <Badge
                                    variant={
                                      dep.resolutionStatus === "INTERNAL_RESOLVED"
                                        ? "default"
                                        : dep.resolutionStatus === "EXTERNAL_PACKAGE"
                                          ? "cyan"
                                          : dep.resolutionStatus === "UNRESOLVED"
                                            ? "warning"
                                            : "secondary"
                                    }
                                  >
                                    {dep.resolutionStatus}
                                  </Badge>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="font-mono text-[11px]">
                          Page {dependenciesQuery.data.pagination.page} of{" "}
                          {Math.max(1, dependenciesQuery.data.pagination.totalPages)} (
                          {dependenciesQuery.data.pagination.totalItems} records)
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={depPage <= 1}
                            onClick={() => setDepPage((p) => Math.max(1, p - 1))}
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={depPage >= dependenciesQuery.data.pagination.totalPages}
                            onClick={() => setDepPage((p) => p + 1)}
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      title="No dependency records found"
                      description="Try adjusting the resolution status filter or search query."
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* TAB 4: CIRCULAR DEPENDENCIES */}
          {activeTab === "cycles" && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <GitBranch className="h-4 w-4 text-red-400" />
                  <span>Circular Dependencies (Tarjan Strongly Connected Components)</span>
                </CardTitle>
                <CardDescription>
                  Internal module cycles detected via Tarjan&apos;s strongly connected components
                  algorithm.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {cyclesQuery.isLoading ? (
                  <LoadingState label="Loading circular dependency analysis..." />
                ) : cyclesQuery.isError || !cyclesQuery.data ? (
                  <ErrorState
                    title="Failed to load circular dependencies"
                    description={
                      cyclesQuery.error instanceof Error
                        ? cyclesQuery.error.message
                        : "Unable to query cycles."
                    }
                    onRetry={() => {
                      void cyclesQuery.refetch();
                    }}
                  />
                ) : cyclesQuery.data.cycleCount === 0 ? (
                  <EmptyState
                    icon={<GitBranch className="h-5 w-5" />}
                    title="No circular dependencies detected"
                    description="The resolved internal module dependency graph is acyclic."
                  />
                ) : (
                  <div className="space-y-3">
                    {cyclesQuery.data.cycles.map((cycle) => (
                      <div
                        key={cycle.id}
                        className="rounded-md border border-red-500/30 bg-red-950/10 p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-semibold text-red-200">
                            {cycle.id}
                          </span>
                          <Badge variant="destructive">{cycle.length} modules in cycle</Badge>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {cycle.files.map((file) => (
                            <button
                              key={file.fileId}
                              type="button"
                              onClick={() => openFileInspector(file.fileId, true)}
                              className="rounded border border-red-500/30 bg-[#070b12] px-2.5 py-1 font-mono text-[11px] text-slate-200 hover:border-emerald-400 hover:text-emerald-300 cursor-pointer"
                            >
                              {file.relativePath}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* TAB 5: FILE DETAIL */}
          {activeTab === "file" && (
            <FileInspectorPanel
              repositoryId={selectedRepoId}
              fileId={selectedFileId}
              onSelectFile={(fileId) => openFileInspector(fileId, true)}
            />
          )}
        </>
      )}
    </div>
  );
}
