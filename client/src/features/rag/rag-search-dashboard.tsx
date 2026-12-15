"use client";

import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { IndexingRunStatus, RagSearchResultItem, RetrievalMethod } from "@reposentinel/shared";
import {
  AlertTriangle,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Play,
  Search,
  Sparkles,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
            className="rounded bg-success/8 px-0.5 text-success underline decoration-success/50"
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
      <PageHeader
        title="Ask your code"
        description="Search by meaning or by name. Every result points to a file and line."
        meta={
          <>
            <IndexingStatusBadge status={latestRun?.status} />
          </>
        }
        actions={
          <>
            <Select
              aria-label="Repository"
              value={selectedRepoId}
              onChange={(e) => {
                setManualRepoId(e.target.value);
                setChunkPage(1);
                searchMutation.reset();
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
              disabled={!selectedRepoId || triggerMutation.isPending || isIndexing}
              onClick={() => void handleTriggerIndexing()}
            >
              <Play className="h-4 w-4" />
              {isIndexing ? "Indexing…" : overview?.hasIndex ? "Update index" : "Build index"}
            </Button>
            {selectedRepoId && (
              <Button asChild>
                <Link href={`/repositories/${encodeURIComponent(selectedRepoId)}/assistant`}>
                  <Sparkles className="h-4 w-4" />
                  Start a conversation
                </Link>
              </Button>
            )}
          </>
        }
      />

      {actionError && <ErrorState title="That didn't work" description={actionError} />}

      {health && !health.qdrantReachable && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-warning/8 px-4 py-3 text-[13px] text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>The search database is unreachable, so results may be limited to name matches.</p>
        </div>
      )}

      {isIndexing && latestRun && (
        <p role="status" className="text-[13px] text-muted-foreground">
          {latestRun.progress}% · {latestRun.currentStage ?? "Working"}
        </p>
      )}

      {/* Live Progress Bar & Errors */}
      {latestRun &&
        (isIndexing || latestRun.status === "FAILED" || latestRun.status === "PARTIAL") && (
          <Card>
            <CardContent className="space-y-2 p-4 text-xs">
              {isIndexing && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-300"
                    style={{ width: `${latestRun.progress}%` }}
                  />
                </div>
              )}
              {latestRun.errorMessage && (
                <div className="rounded border border-danger/30 bg-danger/8 p-2.5 text-xs text-danger">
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
          variant={activeTab === "search" ? "tabActive" : "tab"}
          onClick={() => setActiveTab("search")}
        >
          <Search className="h-3.5 w-3.5" />
          Hybrid Search
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "chunks" ? "tabActive" : "tab"}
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
                    className="h-10 rounded-md border border-input bg-subtle px-3 text-xs text-foreground"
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
            <div className="rounded-md border border-warning/30 bg-warning/8 p-3 text-xs text-warning">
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
                      <span className="text-xs text-muted-foreground">#{idx + 1}</span>
                      <RetrievalMethodBadge method={hit.retrievalMethod} />
                      <Badge variant="secondary" className="text-xs">
                        {hit.language} · {hit.chunkType}
                      </Badge>
                      <span className="text-xs text-success">
                        RRF: {hit.combinedScore.toFixed(4)}
                        {hit.semanticScore !== null
                          ? ` · Sem: ${hit.semanticScore.toFixed(3)}`
                          : ""}
                        {hit.lexicalScore !== null ? ` · Lex: ${hit.lexicalScore.toFixed(3)}` : ""}
                      </span>
                      <Button asChild size="sm" variant="outline" className="ml-auto h-7 text-xs">
                        <Link
                          href={`/code-intelligence?repoId=${encodeURIComponent(selectedRepoId)}&fileId=${encodeURIComponent(hit.fileId)}&tab=file`}
                        >
                          Open in File Inspector
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </Button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-primary">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {hit.relativePath}:{hit.startLine}-{hit.endLine}
                      </span>
                      {hit.qualifiedName && (
                        <span className="text-foreground">· {hit.qualifiedName}</span>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <pre className="max-h-64 overflow-auto rounded-md border border-border bg-subtle p-3 font-mono text-xs leading-relaxed text-foreground">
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
                      className="flex flex-col gap-1.5 rounded-md border border-border bg-subtle p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="text-xs">
                            {chunk.chunkType}
                          </Badge>
                          <Badge
                            variant={chunk.indexingStatus === "INDEXED" ? "default" : "destructive"}
                            className="text-xs"
                          >
                            {chunk.indexingStatus}
                          </Badge>
                          <span className="truncate font-mono text-primary">
                            {chunk.relativePath}:{chunk.startLine}-{chunk.endLine}
                          </span>
                        </div>
                        {chunk.qualifiedName && (
                          <div className="mt-1 text-xs text-foreground">{chunk.qualifiedName}</div>
                        )}
                      </div>
                      <div className="shrink-0 text-xs text-muted-foreground">
                        ~{chunk.tokenEstimate} tok · #{chunk.contentHash.slice(0, 8)}
                      </div>
                    </div>
                  ))}
                </div>

                {chunksQuery.data && chunksQuery.data.pagination.totalPages > 1 && (
                  <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                    <span className="text-muted-foreground">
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
