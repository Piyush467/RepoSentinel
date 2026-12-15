"use client";

import * as React from "react";
import Link from "next/link";
import { FolderGit2, RefreshCw, Trash2 } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Button } from "@/components/ui/button";
import { TickStrip } from "@/components/brand/tick-strip";
import { PageHeader } from "@/components/layout/page-header";
import { languageFill } from "@/lib/severity";
import { useDeleteRepositoryMutation, useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";
import { AddRepositoryPanel } from "./add-repository-panel";
import { formatBytes, formatRelativeDate, IngestionStatusBadge } from "./status-badge";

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
    <div className="animate-rise mx-auto max-w-6xl space-y-8">
      <PageHeader
        title="Repositories"
        description="Add code and open a repository to see what's in it."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[1fr_380px]">
        <section aria-label="Your repositories" className="order-2 min-w-0 space-y-3 xl:order-1">
          {actionError && (
            <ErrorState
              title="That didn't work"
              description={actionError}
              onRetry={() => setActionError(null)}
            />
          )}

          {isLoading && <LoadingState label="Loading your repositories…" />}

          {isError && (
            <ErrorState
              title="Couldn't load your repositories"
              description={error instanceof Error ? error.message : "Please try again."}
              onRetry={() => void refetch()}
            />
          )}

          {!isLoading && !isError && repositories && repositories.length === 0 && (
            <EmptyState
              icon={<FolderGit2 className="h-5 w-5" />}
              title="No repositories yet"
              description="Upload a ZIP or import a public GitHub repository to get started."
            />
          )}

          {repositories?.map((repo) => {
            const languages = Object.entries(repo.languageStats).sort(
              (a, b) => b[1].sizeBytes - a[1].sizeBytes,
            );
            const isConfirming = confirmDeleteId === repo.id;

            return (
              <article
                key={repo.id}
                className="group relative rounded-2xl border border-border p-5 transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-[0_8px_30px_-12px_rgb(37_54_212/0.25)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-xl font-semibold">
                      {/* The link's ::after makes the whole card clickable. */}
                      <Link
                        href={`/repositories/${repo.id}`}
                        className="after:absolute after:inset-0 after:rounded-2xl group-hover:text-primary"
                      >
                        {repo.name}
                      </Link>
                    </h2>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {repo.fullName} · {repo.defaultBranch}
                      {repo.commitSha ? ` · ${repo.commitSha.slice(0, 7)}` : ""}
                    </p>
                  </div>
                  <div className="relative z-10 flex shrink-0 items-center gap-2">
                    <IngestionStatusBadge status={repo.status} />
                    {!isConfirming && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setConfirmDeleteId(repo.id)}
                        title="Delete repository"
                        aria-label={`Delete repository ${repo.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {repo.description && <p className="mt-2 text-[13px]">{repo.description}</p>}

                {repo.status === "FAILED" && repo.errorMessage && (
                  <p className="mt-3 rounded-xl bg-danger/8 px-3 py-2 text-[13px] text-danger">
                    {repo.errorMessage}
                  </p>
                )}

                {languages.length > 0 && (
                  <TickStrip
                    className="mt-4"
                    ticks={64}
                    legend={false}
                    segments={languages.map(([language, stats], i) => ({
                      label: language,
                      value: stats.sizeBytes,
                      color: languageFill(i),
                    }))}
                  />
                )}

                <p className="mt-3 text-xs text-muted-foreground">
                  {[
                    languages
                      .slice(0, 2)
                      .map(([language]) => language)
                      .join(" and "),
                    `${repo.totalFiles.toLocaleString()} files`,
                    formatBytes(repo.repositorySizeBytes),
                    `added ${formatRelativeDate(repo.createdAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>

                {isConfirming && (
                  <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-danger/8 p-2 pl-3">
                    <span className="mr-auto text-[13px] font-medium text-danger">
                      Delete this repository and its results?
                    </span>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => void handleConfirmDelete(repo.id)}
                      disabled={deleteMutation.isPending}
                    >
                      Delete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmDeleteId(null)}
                      disabled={deleteMutation.isPending}
                    >
                      Keep
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </section>

        <div className="order-1 xl:sticky xl:top-6 xl:order-2">
          <AddRepositoryPanel />
        </div>
      </div>
    </div>
  );
}
