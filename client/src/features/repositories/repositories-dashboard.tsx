"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FolderGit2, RefreshCw, Trash2 } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { useDeleteRepositoryMutation, useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";
import { AddRepositoryPanel } from "./add-repository-panel";
import {
  formatBytes,
  formatRelativeDate,
  IngestionStatusBadge,
  SourceTypeBadge,
} from "./status-badge";

export function RepositoriesDashboard() {
  const {
    data: repositories,
    isLoading,
    isError,
    error,
    isFetching,
    refetch,
  } = useRepositoriesQuery();
  const deleteMutation = useDeleteRepositoryMutation();
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const handleConfirmDelete = async (id: string) => {
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to delete repository.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <AddRepositoryPanel />

      <section aria-labelledby="repositories-list-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2
              id="repositories-list-heading"
              className="text-sm font-semibold tracking-tight text-foreground"
            >
              Your Repositories
            </h2>
            <p className="text-xs text-muted-foreground">
              Ingested source repositories scoped to your account. Active jobs refresh
              automatically.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {actionError && (
          <ErrorState
            title="Repository action failed"
            description={actionError}
            onRetry={() => setActionError(null)}
          />
        )}

        {isLoading && <LoadingState label="Loading your repositories..." />}

        {isError && (
          <ErrorState
            title="Failed to load repositories"
            description={
              error instanceof Error ? error.message : "Unable to retrieve repositories."
            }
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {!isLoading && !isError && repositories && repositories.length === 0 && (
          <EmptyState
            icon={<FolderGit2 className="h-5 w-5" />}
            title="No repositories ingested yet"
            description="Upload a repository ZIP archive or import a public GitHub URL above to begin file discovery."
          />
        )}

        {!isLoading && !isError && repositories && repositories.length > 0 && (
          <div className="grid grid-cols-1 gap-3">
            {repositories.map((repo) => {
              const topLanguages = Object.entries(repo.languageStats)
                .sort((a, b) => b[1].fileCount - a[1].fileCount)
                .slice(0, 4);
              const isConfirming = confirmDeleteId === repo.id;

              return (
                <Card
                  key={repo.id}
                  className="border-border bg-card/85 transition-colors hover:border-slate-700"
                >
                  <CardHeader className="pb-3">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/repositories/${repo.id}`}
                            className="truncate text-sm font-semibold text-foreground hover:text-emerald-300"
                          >
                            {repo.name}
                          </Link>
                          <SourceTypeBadge sourceType={repo.sourceType} />
                          <IngestionStatusBadge status={repo.status} />
                        </div>

                        <CardDescription className="font-mono text-[11px]">
                          {repo.fullName} · branch: {repo.defaultBranch}
                          {repo.commitSha ? ` · ${repo.commitSha.slice(0, 7)}` : ""}
                        </CardDescription>

                        {repo.description && (
                          <p className="text-xs text-slate-300">{repo.description}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isConfirming ? (
                          <div className="flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1">
                            <span className="text-[11px] text-red-200">Delete?</span>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => {
                                void handleConfirmDelete(repo.id);
                              }}
                              disabled={deleteMutation.isPending}
                            >
                              Confirm
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={deleteMutation.isPending}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setConfirmDeleteId(repo.id)}
                            title="Delete repository"
                            aria-label={`Delete repository ${repo.name}`}
                          >
                            <Trash2 className="h-4 w-4 text-muted-foreground hover:text-red-400" />
                          </Button>
                        )}

                        <Button asChild variant="secondary" size="sm">
                          <Link href={`/repositories/${repo.id}`}>
                            <span>Inspect</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3">
                    {repo.status === "FAILED" && repo.errorMessage && (
                      <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                        {repo.errorMessage}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs">
                      <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] text-muted-foreground">
                        <span>
                          Files:{" "}
                          <strong className="text-foreground">
                            {repo.eligibleFiles}/{repo.totalFiles}
                          </strong>{" "}
                          eligible
                        </span>
                        <span>
                          Size:{" "}
                          <strong className="text-foreground">
                            {formatBytes(repo.repositorySizeBytes)}
                          </strong>
                        </span>
                        <span>
                          Directories:{" "}
                          <strong className="text-foreground">{repo.directoryCount}</strong>
                        </span>
                        <span>Created: {formatRelativeDate(repo.createdAt)}</span>
                      </div>

                      {topLanguages.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {topLanguages.map(([language, stats]) => (
                            <Badge key={language} variant="secondary">
                              {language} · {stats.fileCount}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
