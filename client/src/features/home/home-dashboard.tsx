"use client";

import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import { TickStrip } from "@/components/brand/tick-strip";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { useAuth } from "@/components/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { SeverityBadge } from "@/features/security/security-badges";
import { IngestionStatusBadge } from "@/features/repositories/status-badge";
import {
  useSecurityAnalyticsFindingsQuery,
  useSecurityAnalyticsSummaryQuery,
} from "@/hooks/use-analytics";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { SEVERITY_FILL } from "@/lib/severity";

export function HomeDashboard() {
  const { user } = useAuth();
  const repositories = useRepositoriesQuery();
  const security = useSecurityAnalyticsSummaryQuery();
  // Severity is declared CRITICAL-first in the database, so ascending puts the worst on top.
  const urgent = useSecurityAnalyticsFindingsQuery({
    status: "OPEN",
    sortBy: "severity",
    sortOrder: "asc",
    limit: 6,
  });

  const repos = repositories.data ?? [];
  const firstName = user?.name.split(" ")[0] ?? "there";

  const addButton = (
    <Button asChild>
      <Link href="/repositories">
        <Plus className="h-4 w-4" />
        Add repository
      </Link>
    </Button>
  );

  if (repositories.isLoading) return <LoadingState label="Loading your repositories…" />;

  if (repositories.isError) {
    return (
      <ErrorState
        title="Couldn't load your repositories"
        description={repositories.error.message}
        onRetry={() => void repositories.refetch()}
      />
    );
  }

  const severities = security.data?.bySeverity ?? [];
  const totalFindings = security.data?.kpis.totalFindings ?? 0;
  const worst = urgent.data?.items ?? [];

  return (
    <div className="animate-rise mx-auto max-w-5xl space-y-10">
      <PageHeader
        title={`Welcome back, ${firstName}`}
        description={
          repos.length
            ? "Here's where your code stands right now."
            : "Add a repository to get your first reading."
        }
        actions={addButton}
      />

      {repos.length === 0 ? (
        <EmptyState
          title="No repositories yet"
          description="Upload a ZIP or import a public GitHub repository. Analysis starts as soon as the files are in."
        />
      ) : (
        <>
          {totalFindings > 0 && (
            <section aria-labelledby="findings-heading">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 id="findings-heading" className="text-sm font-semibold">
                    Findings across your code
                  </h2>
                  <p className="font-display mt-1 text-6xl font-bold tracking-tight tabular-nums">
                    {totalFindings.toLocaleString()}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/security">
                    Review findings
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
              <TickStrip
                className="mt-5"
                ticks={96}
                segments={severities.map(({ severity, count }) => ({
                  label: severity.charAt(0) + severity.slice(1).toLowerCase(),
                  value: count,
                  color: SEVERITY_FILL[severity],
                }))}
              />
            </section>
          )}

          <section aria-labelledby="repos-heading">
            <h2 id="repos-heading" className="text-lg font-semibold">
              Repositories
            </h2>
            <ul className="mt-3 divide-y divide-border border-y border-border">
              {repos.slice(0, 5).map((repo) => (
                <li key={repo.id}>
                  <Link
                    href={`/repositories/${repo.id}`}
                    className="group flex flex-wrap items-center gap-x-6 gap-y-2 py-4 transition-colors hover:bg-subtle sm:px-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold group-hover:text-primary">
                        {repo.name}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {repo.fullName}
                      </span>
                    </span>
                    <span className="text-[13px] text-muted-foreground tabular-nums">
                      {repo.totalFiles.toLocaleString()} files
                    </span>
                    <IngestionStatusBadge status={repo.status} />
                    <ArrowUpRight className="h-4 w-4 text-muted-foreground group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {worst.length > 0 && (
            <section aria-labelledby="urgent-heading">
              <h2 id="urgent-heading" className="text-lg font-semibold">
                Fix these first
              </h2>
              <ul className="mt-3 divide-y divide-border border-y border-border">
                {worst.map((finding) => (
                  <li key={finding.id} className="flex items-start gap-4 py-3.5 sm:px-3">
                    <span className="w-20 shrink-0 pt-0.5">
                      <SeverityBadge severity={finding.severity} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{finding.title}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {finding.relativePath}:{finding.startLine}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
