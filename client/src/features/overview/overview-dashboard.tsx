"use client";

import Link from "next/link";
import { APP_NAVIGATION_ITEMS } from "@reposentinel/shared";
import {
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Server,
  TerminalSquare,
  XCircle,
} from "lucide-react";
import { ErrorState, LoadingState } from "@/components/layout/state-views";
import { NavIcon } from "@/components/layout/nav-icons";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useHealthCheck } from "@/hooks/use-health-check";
import { getApiBaseUrl } from "@/lib/api-client";

function formatUptime(seconds: number): string {
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function OverviewDashboard() {
  const { data, isLoading, isError, error, refetch } = useHealthCheck();
  const apiBaseUrl = getApiBaseUrl();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Top workspace summary banner */}
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card/70 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge variant="cyan">PART 1 FOUNDATION</Badge>
            <span className="font-mono text-[11px] text-muted-foreground">
              Monorepo · Next.js 16 · Express 5 · Prisma
            </span>
          </div>
          <h2 className="mt-2 text-lg font-semibold tracking-tight text-foreground">
            RepoSentinel Control Plane
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Core monorepo shell, API health verification, and local infrastructure bindings.
          </p>
        </div>

        <div className="rounded-md border border-border bg-[#070b12] px-3 py-2 font-mono text-[11px] text-slate-300">
          <div className="text-muted-foreground">API Target</div>
          <div className="mt-0.5 text-emerald-400">{apiBaseUrl}/health</div>
        </div>
      </div>

      {/* Live API & Database Telemetry */}
      <section aria-labelledby="runtime-telemetry-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3
            id="runtime-telemetry-heading"
            className="text-xs font-mono uppercase tracking-wider text-muted-foreground"
          >
            Live Backend Health
          </h3>
          <span className="font-mono text-[11px] text-muted-foreground">GET /api/v1/health</span>
        </div>

        {isLoading && <LoadingState label="Querying Express API health endpoint..." />}

        {isError && (
          <ErrorState
            title="Unable to reach Express API"
            description={
              error instanceof Error
                ? `${error.message}. Ensure the backend server is running at ${apiBaseUrl}.`
                : `Ensure the backend server is running at ${apiBaseUrl}.`
            }
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>API Status</span>
                  <Server className="h-3.5 w-3.5 text-emerald-400" />
                </CardDescription>
                <CardTitle className="flex items-center gap-2 pt-1 font-mono text-base">
                  {data.status === "ok" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-amber-400" />
                  )}
                  <span className="uppercase">{data.status}</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {data.application} v{data.version}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>PostgreSQL</span>
                  <Database className="h-3.5 w-3.5 text-cyan-400" />
                </CardDescription>
                <CardTitle className="flex items-center gap-2 pt-1 font-mono text-base">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      data.services.database === "connected" ? "bg-emerald-400" : "bg-red-400"
                    }`}
                  />
                  <span className="capitalize">{data.services.database}</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Prisma ORM · SELECT 1 probe
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Environment</span>
                  <TerminalSquare className="h-3.5 w-3.5 text-slate-400" />
                </CardDescription>
                <CardTitle className="pt-1 font-mono text-base uppercase">
                  {data.environment}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Uptime: {formatUptime(data.uptimeSeconds)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between">
                  <span>Server Timestamp</span>
                  <Cpu className="h-3.5 w-3.5 text-slate-400" />
                </CardDescription>
                <CardTitle className="pt-1 font-mono text-xs leading-6 text-slate-200">
                  {data.timestamp}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Validated via Zod schema
                </p>
              </CardContent>
            </Card>
          </div>
        )}
      </section>

      <Separator />

      {/* Local Infrastructure Topology & Roadmap */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-cyan-400" />
              <span>Local Infrastructure</span>
            </CardTitle>
            <CardDescription>Defined in infrastructure/docker-compose.yml</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div>
                <div className="font-medium text-foreground">PostgreSQL 16</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  Primary relational store
                </div>
              </div>
              <Badge variant="secondary">:5432</Badge>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div>
                <div className="font-medium text-foreground">Redis 7</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  Queue & cache broker
                </div>
              </div>
              <Badge variant="secondary">:6379</Badge>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div>
                <div className="font-medium text-foreground">Qdrant</div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  Vector search engine
                </div>
              </div>
              <Badge variant="secondary">:6333</Badge>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border bg-[#070b12] px-3 py-2">
              <div>
                <div className="font-medium text-foreground">Ollama (Host)</div>
                <div className="font-mono text-[11px] text-muted-foreground">Local AI fallback</div>
              </div>
              <Badge variant="cyan">:11434</Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Module Navigation Placeholders</CardTitle>
            <CardDescription>
              Planned capabilities across upcoming implementation phases. No mock data is shown.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {APP_NAVIGATION_ITEMS.filter((item) => item.id !== "overview").map((item) => {
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    className="group flex items-start gap-3 rounded-md border border-border bg-[#070b12]/70 p-3 transition-colors hover:border-emerald-500/40 hover:bg-secondary/40"
                  >
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded border border-border bg-card text-muted-foreground group-hover:text-emerald-400">
                      <NavIcon id={item.id} className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-foreground">
                          {item.label}
                        </span>
                        <Badge variant="secondary" className="shrink-0">
                          {item.phase}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
