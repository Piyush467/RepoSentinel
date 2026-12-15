"use client";

import Link from "next/link";
import { APP_NAVIGATION_ITEMS, type NavItemId } from "@reposentinel/shared";
import { NavIcon } from "@/components/layout/nav-icons";
import { PageHeader } from "@/components/layout/page-header";
import { Stat } from "@/components/layout/stat";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { useHealthCheck } from "@/hooks/use-health-check";
import { getApiBaseUrl } from "@/lib/api-client";

/** Default ports from infrastructure/docker-compose.yml. */
const SERVICES = [
  { name: "PostgreSQL 16", role: "Main database", port: "5432" },
  { name: "Redis 7", role: "Job queue and cache", port: "6379" },
  { name: "Qdrant", role: "Vector search", port: "6333" },
  { name: "Ollama (host)", role: "Local AI fallback, optional", port: "11434" },
] as const;

/** Build phase each module arrived in. */
const MODULE_PHASES: Partial<Record<NavItemId, string>> = {
  dashboard: "Phase 10",
  repositories: "Phase 2",
  "code-intelligence": "Phase 3",
  "ai-assistant": "Phase 4",
  security: "Phase 5",
  "code-quality": "Phase 5",
  "code-review": "Phase 6",
  "impact-analysis": "Phase 6",
  reports: "Phase 7",
  settings: "Phase 1",
};

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function DeveloperSetup() {
  const { data, isLoading, isError, error, refetch } = useHealthCheck();
  const apiBaseUrl = getApiBaseUrl();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Developer setup"
        description="Live server status, local services and the modules in this build."
        meta={<code className="font-mono text-xs text-muted-foreground">{apiBaseUrl}/health</code>}
      />

      <section aria-labelledby="status-heading" className="space-y-3">
        <h2 id="status-heading" className="text-lg font-semibold">
          Server status
        </h2>

        {isLoading && <LoadingState label="Checking the server…" />}

        {isError && (
          <ErrorState
            title="Can’t reach the server"
            description={`${error instanceof Error ? `${error.message}. ` : ""}Make sure the backend is running at ${apiBaseUrl}.`}
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-border p-4">
              <Stat label="API status" value={data.status === "ok" ? "OK" : data.status} />
              <p className="mt-2 text-xs text-muted-foreground">
                {data.application} v{data.version}
              </p>
            </div>
            <div className="rounded-xl border border-border p-4">
              <Stat
                label="PostgreSQL"
                value={data.services.database === "connected" ? "Connected" : "Disconnected"}
              />
              <p className="mt-2 text-xs text-muted-foreground">Checked with a test query</p>
            </div>
            <div className="rounded-xl border border-border p-4">
              <Stat label="Environment" value={data.environment} />
              <p className="mt-2 text-xs text-muted-foreground">
                Up for {formatUptime(data.uptimeSeconds)}
              </p>
            </div>
            <div className="rounded-xl border border-border p-4">
              <Stat label="Server time" value={new Date(data.timestamp).toLocaleTimeString()} />
              <p className="mt-2 font-mono text-xs text-muted-foreground">{data.timestamp}</p>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="services-heading" className="space-y-3">
        <div>
          <h2 id="services-heading" className="text-lg font-semibold">
            Local infrastructure
          </h2>
          <p className="text-sm text-muted-foreground">
            Default ports from infrastructure/docker-compose.yml. A local override can change them.
          </p>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {SERVICES.map((service) => (
            <li key={service.name} className="flex items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="block text-sm font-medium">{service.name}</span>
                <span className="block text-xs text-muted-foreground">{service.role}</span>
              </span>
              <code className="font-mono text-xs">:{service.port}</code>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="modules-heading" className="space-y-3">
        <h2 id="modules-heading" className="text-lg font-semibold">
          Modules
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {APP_NAVIGATION_ITEMS.filter((item) => MODULE_PHASES[item.id]).map((item) => (
            <Link
              key={item.id}
              href={item.href}
              className="flex items-start gap-3 rounded-xl border border-border p-4 transition-colors hover:border-primary/40"
            >
              <NavIcon id={item.id} className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{item.label}</span>
                  <Badge variant="secondary">{MODULE_PHASES[item.id]}</Badge>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{item.description}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
