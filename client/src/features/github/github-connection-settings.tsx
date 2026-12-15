"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Link2Off,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useAccessibleGitHubReposQuery,
  useCompleteGitHubOAuthMutation,
  useDisconnectGitHubMutation,
  useGitHubOverviewQuery,
  useStartGitHubOAuthMutation,
} from "@/hooks/use-github";
import { ApiClientError } from "@/lib/api-client";

export function GitHubConnectionSettings() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const overviewQuery = useGitHubOverviewQuery();
  const startOAuthMutation = useStartGitHubOAuthMutation();
  const completeOAuthMutation = useCompleteGitHubOAuthMutation();
  const disconnectMutation = useDisconnectGitHubMutation();

  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);
  const callbackHandledRef = React.useRef(false);

  const isConnected = Boolean(
    overviewQuery.data?.connection && overviewQuery.data.connection.status === "ACTIVE",
  );
  const accessibleReposQuery = useAccessibleGitHubReposQuery(isConnected, 1);

  React.useEffect(() => {
    const isCallback = searchParams.get("github_callback") === "1";
    const code = searchParams.get("code");
    const state = searchParams.get("state");
    if (!isCallback || !code || !state || callbackHandledRef.current) {
      return;
    }

    callbackHandledRef.current = true;
    setActionError(null);
    completeOAuthMutation
      .mutateAsync({ code, state })
      .then((res) => {
        setActionNotice(`Connected GitHub account @${res.connection.githubLogin}.`);
        router.replace(res.redirectPath || "/settings");
      })
      .catch((err) => {
        setActionError(err instanceof ApiClientError ? err.message : "Couldn’t connect to GitHub.");
        router.replace("/settings");
      });
  }, [searchParams, completeOAuthMutation, router]);

  async function handleConnectGitHub() {
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await startOAuthMutation.mutateAsync("/settings");
      window.location.assign(res.authorizeUrl);
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Couldn’t start the GitHub sign-in.",
      );
    }
  }

  async function handleDisconnectGitHub() {
    setActionError(null);
    setActionNotice(null);
    try {
      await disconnectMutation.mutateAsync();
      setActionNotice("GitHub disconnected. Automatic pull request reviews are off.");
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : "Failed to disconnect GitHub account.",
      );
    }
  }

  const config = overviewQuery.data?.config;
  const connection = overviewQuery.data?.connection;
  const installations = overviewQuery.data?.installations ?? [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <GitBranch className="h-4 w-4 text-primary" />
              <span>GitHub</span>
            </CardTitle>
            <CardDescription>Connect GitHub to review pull requests.</CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${overviewQuery.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {actionError && (
          <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/8 px-3 py-2 text-xs text-danger">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {actionNotice && (
          <div className="flex items-start gap-2 rounded-md border border-success/30 bg-success/8 px-3 py-2 text-xs text-success">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}

        {completeOAuthMutation.isPending && (
          <div className="flex items-center gap-2 text-xs text-primary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Finishing GitHub sign-in…
          </div>
        )}

        {overviewQuery.isLoading ? (
          <div className="text-xs text-muted-foreground">Loading GitHub…</div>
        ) : overviewQuery.isError ? (
          <div className="rounded-md border border-danger/30 bg-danger/8 px-3 py-2 text-xs text-danger">
            {overviewQuery.error.message}
          </div>
        ) : config ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-md border border-border bg-subtle px-3 py-2">
                <div className="text-xs text-muted-foreground">Sign-in</div>
                <Badge variant={config.oauthConfigured ? "default" : "secondary"} className="mt-1">
                  {config.oauthConfigured ? "CONFIGURED" : "UNCONFIGURED"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2">
                <div className="text-xs text-muted-foreground">GitHub App</div>
                <Badge
                  variant={config.githubAppConfigured ? "default" : "secondary"}
                  className="mt-1"
                >
                  {config.githubAppConfigured ? "CONFIGURED" : "OPTIONAL"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2">
                <div className="text-xs text-muted-foreground">Webhooks</div>
                <Badge
                  variant={config.webhookConfigured ? "default" : "secondary"}
                  className="mt-1"
                >
                  {config.webhookConfigured ? "HMAC READY" : "UNCONFIGURED"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-subtle px-3 py-2">
                <div className="text-xs text-muted-foreground">Token encryption</div>
                <Badge
                  variant={config.encryptionConfigured ? "default" : "warning"}
                  className="mt-1"
                >
                  {config.encryptionConfigured ? "AES-256-GCM" : "MISSING KEY"}
                </Badge>
              </div>
            </div>

            {!config.oauthConfigured && !config.githubAppConfigured && (
              <div className="space-y-1.5 rounded-md border border-warning/30 bg-warning/8 px-3 py-2.5 text-xs text-warning">
                <div className="font-semibold">GitHub isn’t set up on this server</div>
                <p className="text-xs text-warning">
                  Configure <code>GITHUB_TOKEN_ENCRYPTION_KEY</code>, <code>GITHUB_CLIENT_ID</code>,{" "}
                  <code>GITHUB_CLIENT_SECRET</code>, and <code>GITHUB_OAUTH_REDIRECT_URI</code> in
                  the backend <code>.env</code> to turn it on. You can still import public
                  repositories by URL.
                </p>
              </div>
            )}

            {connection ? (
              <div className="space-y-3 rounded-md border border-border bg-subtle p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="h-5 w-5 text-success" />
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        Connected as <span className="">@{connection.githubLogin}</span>
                        {connection.githubName ? ` (${connection.githubName})` : ""}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Mode: {connection.connectionType} · Scopes:{" "}
                        {connection.scopes.length > 0 ? connection.scopes.join(", ") : "default"}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {config.githubAppSlug && (
                      <Button asChild variant="outline" size="sm">
                        <a
                          href={`https://github.com/apps/${encodeURIComponent(config.githubAppSlug)}/installations/new`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Manage App Install
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleDisconnectGitHub()}
                      disabled={disconnectMutation.isPending}
                    >
                      <Link2Off className="h-3.5 w-3.5 text-danger" />
                      Disconnect
                    </Button>
                  </div>
                </div>

                {installations.length > 0 && (
                  <div className="space-y-1 border-t border-border pt-2">
                    <div className="text-xs text-muted-foreground">
                      GitHub App Installations ({installations.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {installations.map((inst) => (
                        <Badge key={inst.id} variant="cyan" className="text-xs">
                          @{inst.accountLogin} (#{inst.installationId} · {inst.repositorySelection}{" "}
                          · {inst.linkedReposCount} linked)
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {accessibleReposQuery.data && accessibleReposQuery.data.items.length > 0 && (
                  <div className="space-y-1 border-t border-border pt-2">
                    <div className="text-xs text-muted-foreground">
                      Repositories you can access ({accessibleReposQuery.data.items.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {accessibleReposQuery.data.items.slice(0, 8).map((repo) => (
                        <Badge
                          key={repo.githubRepoId}
                          variant="secondary"
                          className="font-mono text-xs"
                        >
                          {repo.fullName} ({repo.defaultBranch})
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-subtle px-3 py-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-foreground">
                    No GitHub Account Connected
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Access tokens are stored encrypted and never sent to your browser.
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleConnectGitHub()}
                  disabled={
                    !config.oauthConfigured ||
                    !config.encryptionConfigured ||
                    startOAuthMutation.isPending
                  }
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  Connect GitHub Account
                </Button>
              </div>
            )}

            <div className="space-y-1 rounded-md border border-border/70 bg-subtle px-3 py-2 text-xs text-muted-foreground">
              <div className="text-xs text-foreground">Permissions we ask for</div>
              {config.requiredPermissions.map((perm) => (
                <div key={perm.name} className="flex items-start gap-2">
                  <Badge variant="secondary" className="shrink-0 text-xs">
                    {perm.name}: {perm.access}
                  </Badge>
                  <span>{perm.reason}</span>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
