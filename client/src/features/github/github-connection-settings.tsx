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
        setActionError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to complete GitHub OAuth authorization.",
        );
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
        err instanceof ApiClientError ? err.message : "Unable to initiate GitHub OAuth flow.",
      );
    }
  }

  async function handleDisconnectGitHub() {
    setActionError(null);
    setActionNotice(null);
    try {
      await disconnectMutation.mutateAsync();
      setActionNotice("Disconnected GitHub account and disabled automated PR triggers.");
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
              <GitBranch className="h-4 w-4 text-cyan-400" />
              <span>GitHub Integration & App Automation</span>
            </CardTitle>
            <CardDescription>
              Connect your GitHub account via OAuth + PKCE or GitHub App installations to sync
              branches and run automated AI PR reviews.
            </CardDescription>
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
          <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {actionNotice && (
          <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}

        {completeOAuthMutation.isPending && (
          <div className="flex items-center gap-2 font-mono text-xs text-cyan-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Completing GitHub OAuth authorization...
          </div>
        )}

        {overviewQuery.isLoading ? (
          <div className="font-mono text-xs text-muted-foreground">
            Loading GitHub integration configuration...
          </div>
        ) : overviewQuery.isError ? (
          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {overviewQuery.error.message}
          </div>
        ) : config ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                <div className="font-mono text-[10px] text-muted-foreground">OAuth</div>
                <Badge variant={config.oauthConfigured ? "default" : "secondary"} className="mt-1">
                  {config.oauthConfigured ? "CONFIGURED" : "UNCONFIGURED"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                <div className="font-mono text-[10px] text-muted-foreground">GitHub App</div>
                <Badge
                  variant={config.githubAppConfigured ? "default" : "secondary"}
                  className="mt-1"
                >
                  {config.githubAppConfigured ? "CONFIGURED" : "OPTIONAL"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                <div className="font-mono text-[10px] text-muted-foreground">Webhooks</div>
                <Badge
                  variant={config.webhookConfigured ? "default" : "secondary"}
                  className="mt-1"
                >
                  {config.webhookConfigured ? "HMAC READY" : "UNCONFIGURED"}
                </Badge>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2">
                <div className="font-mono text-[10px] text-muted-foreground">Token Encryption</div>
                <Badge
                  variant={config.encryptionConfigured ? "default" : "warning"}
                  className="mt-1"
                >
                  {config.encryptionConfigured ? "AES-256-GCM" : "MISSING KEY"}
                </Badge>
              </div>
            </div>

            {!config.oauthConfigured && !config.githubAppConfigured && (
              <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-100">
                <div className="font-semibold">GitHub OAuth / App Setup Required</div>
                <p className="text-[11px] text-amber-200/90">
                  Configure <code>GITHUB_TOKEN_ENCRYPTION_KEY</code>, <code>GITHUB_CLIENT_ID</code>,{" "}
                  <code>GITHUB_CLIENT_SECRET</code>, and <code>GITHUB_OAUTH_REDIRECT_URI</code> in
                  the backend <code>.env</code> to enable live GitHub authentication. Public GitHub
                  URL repository imports remain available without OAuth.
                </p>
              </div>
            )}

            {connection ? (
              <div className="space-y-3 rounded-md border border-border bg-[#070b12] p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="h-5 w-5 text-emerald-400" />
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        Connected as <span className="font-mono">@{connection.githubLogin}</span>
                        {connection.githubName ? ` (${connection.githubName})` : ""}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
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
                      <Link2Off className="h-3.5 w-3.5 text-red-400" />
                      Disconnect
                    </Button>
                  </div>
                </div>

                {installations.length > 0 && (
                  <div className="space-y-1 border-t border-border pt-2">
                    <div className="font-mono text-[10px] uppercase text-muted-foreground">
                      GitHub App Installations ({installations.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {installations.map((inst) => (
                        <Badge key={inst.id} variant="cyan" className="font-mono text-[11px]">
                          @{inst.accountLogin} (#{inst.installationId} · {inst.repositorySelection}{" "}
                          · {inst.linkedReposCount} linked)
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {accessibleReposQuery.data && accessibleReposQuery.data.items.length > 0 && (
                  <div className="space-y-1 border-t border-border pt-2">
                    <div className="font-mono text-[10px] uppercase text-muted-foreground">
                      Sample Accessible GitHub Repositories (
                      {accessibleReposQuery.data.items.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {accessibleReposQuery.data.items.slice(0, 8).map((repo) => (
                        <Badge
                          key={repo.githubRepoId}
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          {repo.fullName} ({repo.defaultBranch})
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-[#070b12] px-3 py-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-medium text-foreground">
                    No GitHub Account Connected
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Tokens are encrypted at rest with AES-256-GCM and never sent to the browser.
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

            <div className="space-y-1 rounded-md border border-border/70 bg-[#070b12]/60 px-3 py-2 text-[11px] text-muted-foreground">
              <div className="font-mono text-[10px] uppercase text-foreground">
                Least-Privilege GitHub Permissions
              </div>
              {config.requiredPermissions.map((perm) => (
                <div key={perm.name} className="flex items-start gap-2">
                  <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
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
