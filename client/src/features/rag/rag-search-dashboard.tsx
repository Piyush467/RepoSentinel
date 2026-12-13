"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { IndexingRunStatus, RagSearchResultItem, RetrievalMethod } from "@reposentinel/shared";
import {
  AlertTriangle,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  ExternalLink,
  FileCode2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import {
  isActiveIndexingRunStatus,
  useRepositoryChunksQuery,
  useRepositoryIndexingOverviewQuery,
  useRepositoryRagHealthQuery,
  useRepositorySearchMutation,
  useTriggerRepositoryIndexingMutation,
} from "@/hooks/use-rag";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

type RagTab = "search" | "chunks";

function IndexingStatusBadge({ status }: { status?: IndexingRunStatus | null }) {
  if (!status) {
    return <Badge variant="secondary">NOT INDEXED</Badge>;
  }
  switch (status) {
    case "COMPLETED":
      return <Badge variant="default">COMPLETED</Badge>;
    case "PARTIAL":
      return <Badge variant="warning">PARTIAL</Badge>;
    case "FAILED":
      return <Badge variant="destructive">FAILED</Badge>;
    default:
      return <Badge variant="cyan">{status.replace(/_/g, " ")}</Badge>;
  }
}

function RetrievalMethodBadge({ method }: { method: RetrievalMethod }) {
  switch (method) {
    case "HYBRID":
      return <Badge variant="default">HYBRID (RRF)</Badge>;
    case "SEMANTIC":
      return <Badge variant="cyan">SEMANTIC (QDRANT)</Badge>;
    case "LEXICAL":
      return <Badge variant="warning">LEXICAL</Badge>;
  }
}

function HighlightedSnippet({ snippet, query }: { snippet: string; query: string }) {
  const terms = React.useMemo(
    () =>
      query
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
        .slice(0, 6),
    [query],
  );

  if (terms.length === 0) {
    return <>{snippet}</>;
  }

  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = snippet.split(regex);

  return (
    <>
      {parts.map((part, idx) => {
        const isMatch = terms.some((t) => t.toLowerCase() === part.toLowerCase());
        return isMatch ? (
          <mark
            key={idx}
            className="rounded bg-emerald-500/25 px-0.5 text-emerald-200 underline decoration-emerald-400/50"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </>
  );
}

export function RagSearchDashboard() {
  const searchParams = useSearchParams();
  const initialRepoId = searchParams.get("repoId") ?? "";

  const reposQuery = useRepositoriesQuery();
  const completedRepos = React.useMemo(
    () => (reposQuery.data ?? []).filter((repo) => repo.status === "COMPLETED"),
    [reposQuery.data],
  );

  const [manualRepoId, setManualRepoId] = React.useState<string>(initialRepoId);
  const selectedRepoId = manualRepoId || completedRepos[0]?.id || "";

  const [activeTab, setActiveTab] = React.useState<RagTab>("search");
  const [queryInput, setQueryInput] = React.useState("");
  const [languageFilter, setLanguageFilter] = React.useState("");
  const [topK, setTopK] = React.useState(10);
  const [chunkPage, setChunkPage] = React.useState(1);
  const [chunkSearch, setChunkSearch] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);

  const overviewQuery = useRepositoryIndexingOverviewQuery(selectedRepoId, Boolean(selectedRepoId));
  const healthQuery = useRepositoryRagHealthQuery(selectedRepoId, Boolean(selectedRepoId));
  const chunksQuery = useRepositoryChunksQuery(
    selectedRepoId,
    {
      page: chunkPage,
      limit: 20,
      search: chunkSearch.trim() || undefined,
    },
    Boolean(selectedRepoId) && activeTab === "chunks" && Boolean(overviewQuery.data?.hasIndex),
  );

  const triggerMutation = useTriggerRepositoryIndexingMutation(selectedRepoId);
  const searchMutation = useRepositorySearchMutation(selectedRepoId);

  const handleTriggerIndexing = async () => {
    if (!selectedRepoId) return;
    setActionError(null);
    try {
      await triggerMutation.mutateAsync();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to enqueue RAG indexing run.",
      );
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepoId || !queryInput.trim()) return;
    setActionError(null);
    try {
      await searchMutation.mutateAsync({
        query: queryInput.trim(),
        topK,
        language: languageFilter.trim() || undefined,
      });
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Search request failed.");
    }
  };

  if (reposQuery.isLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <LoadingState label="Loading ingested repositories for RAG indexing & search..." />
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
          icon={<Sparkles className="h-5 w-5" />}
          title="No ready repositories available"
          description="Upload a ZIP archive or import a public GitHub repository first to generate AST-aware code chunks, local 384-d embeddings, and Qdrant hybrid search."
          badge={
            <Button asChild size="sm">
              <Link href="/repositories">Go to Repositories</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const overview = overviewQuery.data;
  const latestRun = overview?.latestRun ?? null;
  const embeddingIndex = overview?.embeddingIndex ?? null;
  const health = healthQuery.data ?? null;
  const isIndexing = isActiveIndexingRunStatus(latestRun?.status);
  const searchResponse = searchMutation.data ?? null;
  const results: RagSearchResultItem[] = searchResponse?.results ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Phase Notice + Repository Selector Header */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Target Repository
              </div>
              <select
                aria-label="Select repository for RAG indexing and search"
                value={selectedRepoId}
                onChange={(e) => {
                  setManualRepoId(e.target.value);
                  setChunkPage(1);
                  searchMutation.reset();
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
                Index Status
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <IndexingStatusBadge status={latestRun?.status} />
                {latestRun && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {latestRun.progress}% · {latestRun.currentStage ?? "Idle"}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="cyan" className="font-mono text-[10px]">
              Part 6–8 · RAG Search &amp; Agentic Assistant
            </Badge>
            {selectedRepoId && (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/repositories/${encodeURIComponent(selectedRepoId)}/assistant`}>
                  <Sparkles className="h-3.5 w-3.5" />
                  Open AI Assistant
                </Link>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void overviewQuery.refetch();
                void healthQuery.refetch();
              }}
              disabled={overviewQuery.isFetching}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!selectedRepoId || triggerMutation.isPending || isIndexing}
              onClick={() => void handleTriggerIndexing()}
            >
              <Play className="h-3.5 w-3.5" />
              {isIndexing
                ? "Indexing..."
                : overview?.hasIndex
                  ? "Incremental Re-index"
                  : "Build Vector Index"}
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

      {/* Embedding Model & Qdrant Health Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              Local Embedding Model
            </CardDescription>
            <CardTitle className="truncate font-mono text-sm">
              {health?.embeddingModel ?? "Xenova/all-MiniLM-L6-v2"}
            </CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-[11px] text-muted-foreground">
            {health?.embeddingDimensions ?? 384}-d CPU ·{" "}
            {health?.embeddingModelReady ? "Loaded" : "Lazy / On-demand"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Database className="h-3.5 w-3.5 text-emerald-400" />
              Qdrant Vector Store
            </CardDescription>
            <CardTitle className="font-mono text-sm">
              {health?.qdrantReachable ? "Connected" : "Unavailable"}
            </CardTitle>
          </CardHeader>
          <CardContent className="truncate font-mono text-[11px] text-muted-foreground">
            {health?.qdrantCollectionExists
              ? `${health.collectionName} (${health.qdrantVectorDimensions ?? 384}-d)`
              : "Collection created on first index"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Boxes className="h-3.5 w-3.5 text-amber-400" />
              Indexed Code Chunks
            </CardDescription>
            <CardTitle className="font-mono text-2xl">
              {embeddingIndex?.indexedChunkCount ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-[11px] text-muted-foreground">
            {latestRun
              ? `${latestRun.embeddedChunks} embedded · ${latestRun.skippedUnchangedChunks} skipped`
              : "Run indexing to chunk AST"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Last Incremental Run</CardDescription>
            <CardTitle className="font-mono text-sm">
              {embeddingIndex?.lastIndexedAt
                ? formatRelativeDate(embeddingIndex.lastIndexedAt)
                : "Never indexed"}
            </CardTitle>
          </CardHeader>
          <CardContent className="font-mono text-[11px] text-muted-foreground">
            {latestRun?.durationMs != null
              ? `Duration ${(latestRun.durationMs / 1000).toFixed(2)}s · Stale removed: ${latestRun.removedStaleChunks}`
              : "Secret files excluded automatically"}
          </CardContent>
        </Card>
      </div>

      {/* Live Progress Bar & Errors */}
      {latestRun &&
        (isIndexing || latestRun.status === "FAILED" || latestRun.status === "PARTIAL") && (
          <Card>
            <CardContent className="space-y-2 p-4 text-xs">
              {isIndexing && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-300"
                    style={{ width: `${latestRun.progress}%` }}
                  />
                </div>
              )}
              {latestRun.errorMessage && (
                <div className="rounded border border-red-500/30 bg-red-500/10 p-2.5 font-mono text-[11px] text-red-200">
                  {latestRun.errorMessage}
                </div>
              )}
            </CardContent>
          </Card>
        )}

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-2">
        <Button
          type="button"
          size="sm"
          variant={activeTab === "search" ? "default" : "ghost"}
          onClick={() => setActiveTab("search")}
        >
          <Search className="h-3.5 w-3.5" />
          Hybrid Search
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "chunks" ? "default" : "ghost"}
          onClick={() => setActiveTab("chunks")}
        >
          <Boxes className="h-3.5 w-3.5" />
          Indexed Chunks ({embeddingIndex?.indexedChunkCount ?? 0})
        </Button>
      </div>

      {activeTab === "search" ? (
        <div className="space-y-4">
          {/* Natural Language + Lexical Search Form */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Repository Hybrid Retrieval (RRF)</CardTitle>
              <CardDescription className="text-xs">
                Combines local 384-d semantic embeddings in Qdrant with PostgreSQL lexical
                identifier matching via Reciprocal Rank Fusion.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex flex-col gap-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={queryInput}
                      onChange={(e) => setQueryInput(e.target.value)}
                      placeholder="Ask about a function, authentication flow, error handler, or symbol name..."
                      className="pl-9 text-xs"
                    />
                  </div>
                  <Input
                    value={languageFilter}
                    onChange={(e) => setLanguageFilter(e.target.value)}
                    placeholder="Language (optional, e.g. TypeScript)"
                    className="sm:w-52 text-xs"
                  />
                  <select
                    aria-label="Max search results"
                    value={topK}
                    onChange={(e) => setTopK(Number(e.target.value))}
                    className="h-10 rounded-md border border-input bg-[#070b12] px-3 text-xs text-foreground"
                  >
                    <option value={5}>Top 5</option>
                    <option value={10}>Top 10</option>
                    <option value={20}>Top 20</option>
                  </select>
                  <Button type="submit" disabled={!queryInput.trim() || searchMutation.isPending}>
                    {searchMutation.isPending ? "Searching..." : "Search Code"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {searchResponse && !searchResponse.semanticAvailable && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <span className="font-semibold">Semantic search unavailable:</span>{" "}
              {searchResponse.semanticError ?? "Local embedding model or Qdrant unavailable."}{" "}
              Showing verified lexical matches only.
            </div>
          )}

          {searchMutation.isPending ? (
            <LoadingState label="Embedding query and fusing semantic + lexical rankings..." />
          ) : searchMutation.isError ? (
            <ErrorState
              title="Search execution failed"
              description={searchMutation.error.message}
            />
          ) : searchResponse && results.length === 0 ? (
            <EmptyState
              icon={<Search className="h-5 w-5" />}
              title="No matching repository evidence found"
              description={
                overview?.hasIndex
                  ? `No indexed chunks matched "${searchResponse.query}" above the ${searchResponse.minScore} relevance threshold.`
                  : "Build the vector index first so semantic and lexical chunk records exist for this repository."
              }
            />
          ) : (
            <div className="space-y-3">
              {results.map((hit, idx) => (
                <Card key={hit.chunkId}>
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">#{idx + 1}</span>
                      <RetrievalMethodBadge method={hit.retrievalMethod} />
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {hit.language} · {hit.chunkType}
                      </Badge>
                      <span className="font-mono text-[11px] text-emerald-300">
                        RRF: {hit.combinedScore.toFixed(4)}
                        {hit.semanticScore !== null
                          ? ` · Sem: ${hit.semanticScore.toFixed(3)}`
                          : ""}
                        {hit.lexicalScore !== null ? ` · Lex: ${hit.lexicalScore.toFixed(3)}` : ""}
                      </span>
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="ml-auto h-7 text-[11px]"
                      >
                        <Link
                          href={`/code-intelligence?repoId=${encodeURIComponent(selectedRepoId)}&fileId=${encodeURIComponent(hit.fileId)}&tab=file`}
                        >
                          Open in File Inspector
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </Button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-cyan-300">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {hit.relativePath}:{hit.startLine}-{hit.endLine}
                      </span>
                      {hit.qualifiedName && (
                        <span className="text-slate-300">· {hit.qualifiedName}</span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <pre className="max-h-64 overflow-auto rounded-md border border-border bg-[#060a11] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
                      <HighlightedSnippet
                        snippet={hit.snippet}
                        query={searchResponse?.query ?? ""}
                      />
                    </pre>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-sm">Indexed AST Chunks</CardTitle>
                <CardDescription className="text-xs">
                  Chunk metadata stored in PostgreSQL synced by content hash with Qdrant vectors.
                </CardDescription>
              </div>
              <Input
                value={chunkSearch}
                onChange={(e) => {
                  setChunkSearch(e.target.value);
                  setChunkPage(1);
                }}
                placeholder="Filter by file or symbol..."
                className="h-8 sm:w-64 text-xs"
              />
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {chunksQuery.isLoading ? (
              <LoadingState label="Loading indexed chunk metadata..." />
            ) : (chunksQuery.data?.items ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No indexed chunks found for this repository yet.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {(chunksQuery.data?.items ?? []).map((chunk) => (
                    <div
                      key={chunk.id}
                      className="flex flex-col gap-1.5 rounded-md border border-border bg-[#070b12] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            {chunk.chunkType}
                          </Badge>
                          <Badge
                            variant={chunk.indexingStatus === "INDEXED" ? "default" : "destructive"}
                            className="font-mono text-[10px]"
                          >
                            {chunk.indexingStatus}
                          </Badge>
                          <span className="truncate font-mono text-cyan-300">
                            {chunk.relativePath}:{chunk.startLine}-{chunk.endLine}
                          </span>
                        </div>
                        {chunk.qualifiedName && (
                          <div className="mt-1 font-mono text-[11px] text-slate-300">
                            {chunk.qualifiedName}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        ~{chunk.tokenEstimate} tok · #{chunk.contentHash.slice(0, 8)}
                      </div>
                    </div>
                  ))}
                </div>

                {chunksQuery.data && chunksQuery.data.pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                    <span className="font-mono text-muted-foreground">
                      Page {chunksQuery.data.pagination.page} of{" "}
                      {chunksQuery.data.pagination.totalPages} (
                      {chunksQuery.data.pagination.totalItems} chunks)
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={chunkPage <= 1}
                        onClick={() => setChunkPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={chunkPage >= chunksQuery.data.pagination.totalPages}
                        onClick={() => setChunkPage((p) => p + 1)}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
