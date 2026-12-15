"use client";

import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import { Bot, RefreshCw, ShieldCheck, User as UserIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "@/features/auth/change-password-form";
import { GitHubConnectionSettings } from "@/features/github/github-connection-settings";
import { AppearanceSettings } from "@/features/settings/appearance-settings";
import { useAiHealth } from "@/hooks/use-ai-health";

function providerStatusBadgeVariant(
  status: "healthy" | "unconfigured" | "disabled" | "unavailable" | "degraded",
) {
  switch (status) {
    case "healthy":
      return "default" as const;
    case "degraded":
      return "warning" as const;
    case "unavailable":
      return "destructive" as const;
    default:
      return "secondary" as const;
  }
}

export default function SettingsPage() {
  const { user } = useAuth();
  const aiHealthQuery = useAiHealth(Boolean(user));

  return (
    <div className="animate-rise mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Settings"
        description="Your account, theme, AI providers and GitHub connection."
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-success" />
            <span>Account</span>
          </CardTitle>
          <CardDescription>Who you are signed in as.</CardDescription>
        </CardHeader>
        <CardContent>
          {user && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border bg-subtle px-3 py-2.5">
                <div className="text-xs text-muted-foreground">Name</div>
                <div className="mt-0.5 text-sm font-medium text-foreground">{user.name}</div>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2.5">
                <div className="text-xs text-muted-foreground">Email</div>
                <div className="mt-0.5 text-xs text-foreground">{user.email}</div>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2.5">
                <div className="text-xs text-muted-foreground">Role</div>
                <div className="mt-1 flex items-center gap-2">
                  <Badge variant="cyan">
                    <ShieldCheck className="h-3 w-3" />
                    {user.role}
                  </Badge>
                </div>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2.5">
                <div className="text-xs text-muted-foreground">Last Login</div>
                <div className="mt-0.5 text-xs text-foreground">
                  {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : "This session"}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <AppearanceSettings />

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-primary" />
                <span>AI providers</span>
              </CardTitle>
              <CardDescription>
                Used for answers and reviews. Keys stay on the server.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void aiHealthQuery.refetch()}
              disabled={aiHealthQuery.isFetching}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {aiHealthQuery.isLoading ? (
            <div className="text-xs text-muted-foreground">Checking configured AI providers...</div>
          ) : aiHealthQuery.isError ? (
            <div className="rounded-md border border-danger/30 bg-danger/8 px-3 py-2 text-xs text-danger">
              {aiHealthQuery.error.message}
            </div>
          ) : aiHealthQuery.data ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge
                  variant={
                    aiHealthQuery.data.overallStatus === "ready"
                      ? "default"
                      : aiHealthQuery.data.overallStatus === "degraded"
                        ? "warning"
                        : "secondary"
                  }
                >
                  Status: {aiHealthQuery.data.overallStatus.toUpperCase()}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  Primary: {aiHealthQuery.data.primaryProvider} · Fallback:{" "}
                  {aiHealthQuery.data.fallbackEnabled
                    ? aiHealthQuery.data.fallbackProvider
                    : "disabled"}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {aiHealthQuery.data.providers.map((provider) => (
                  <div
                    key={provider.provider}
                    className="space-y-1.5 rounded-md border border-border bg-subtle px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {provider.provider} ({provider.role})
                      </span>
                      <Badge variant={providerStatusBadgeVariant(provider.status)}>
                        {provider.status.toUpperCase()}
                      </Badge>
                    </div>
                    <div className="text-xs text-primary">Model: {provider.modelName}</div>
                    <p className="text-xs text-muted-foreground">{provider.message}</p>
                    {provider.latencyMs !== null && (
                      <div className="text-xs text-muted-foreground">
                        Check latency: {provider.latencyMs} ms
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <React.Suspense
        fallback={
          <div className="text-xs text-muted-foreground">Loading GitHub integration panel...</div>
        }
      >
        <GitHubConnectionSettings />
      </React.Suspense>

      <ChangePasswordForm />
    </div>
  );
}
