import crypto from "node:crypto";
import type {
  GitHubConfigStatusPayload,
  GitHubConnectionSummary,
  GitHubInstallationSummary,
  GitHubOverviewPayload,
} from "@reposentinel/shared";
import { z } from "zod";
import { env, prisma } from "../../config/index.js";
import { AppError } from "../../utils/app-error.js";
import { logger } from "../../utils/logger.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { createGitHubAppJwt, isGitHubAppConfigured } from "./github-app-jwt.js";
import { githubRequestJson } from "./github-http.client.js";
import {
  createPkceChallenge,
  decryptGitHubSecret,
  encryptGitHubSecret,
  hashOAuthState,
  isTokenEncryptionConfigured,
} from "./token-crypto.service.js";

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const installationTokenCache = new Map<number, { token: string; expiresAtMs: number }>();

const githubOAuthTokenResponseSchema = z.object({
  access_token: z.string().min(1).optional(),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  refresh_token_expires_in: z.number().int().positive().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

const githubUserResponseSchema = z.object({
  id: z.union([z.number().int(), z.string()]),
  login: z.string().min(1),
  name: z.string().nullable().optional(),
  avatar_url: z.string().url().nullable().optional(),
});

const githubInstallationsResponseSchema = z.object({
  total_count: z.number().int().optional(),
  installations: z
    .array(
      z.object({
        id: z.number().int().positive(),
        account: z
          .object({
            id: z.union([z.number().int(), z.string()]),
            login: z.string().min(1),
            type: z.string().default("User"),
          })
          .nullable(),
        target_type: z.string().default("User"),
        repository_selection: z.string().default("selected"),
        permissions: z.record(z.string(), z.string()).default({}),
        events: z.array(z.string()).default([]),
        suspended_at: z.string().nullable().optional(),
      }),
    )
    .default([]),
});

const installationAccessTokenSchema = z.object({
  token: z.string().min(1),
  expires_at: z.string(),
});

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.GITHUB_OAUTH_REDIRECT_URI);
}

export function getGitHubConfigStatus(): GitHubConfigStatusPayload {
  return {
    oauthConfigured: isGitHubOAuthConfigured(),
    githubAppConfigured: isGitHubAppConfigured(),
    webhookConfigured: Boolean(env.GITHUB_WEBHOOK_SECRET && env.GITHUB_WEBHOOK_SECRET.length >= 16),
    encryptionConfigured: isTokenEncryptionConfigured(),
    oauthRedirectUri: env.GITHUB_OAUTH_REDIRECT_URI ?? null,
    githubAppSlug: env.GITHUB_APP_SLUG ?? null,
    requiredPermissions: [
      {
        name: "Contents",
        access: "read",
        reason: "Read repository metadata, branches, and synchronize repository snapshots.",
      },
      {
        name: "Metadata",
        access: "read",
        reason: "Mandatory read-only permission for listing repositories and installation status.",
      },
      {
        name: "Pull requests",
        access: "write",
        reason:
          "Read pull requests/changed files and publish explicitly authorized RepoSentinel review summaries and inline comments.",
      },
    ],
    supportedWebhookEvents: [
      "pull_request (opened, synchronize, reopened, ready_for_review, closed)",
      "installation (created, deleted, suspend, unsuspend)",
      "installation_repositories (added, removed)",
    ],
  };
}

function toConnectionSummary(conn: {
  id: string;
  connectionType: "OAUTH" | "GITHUB_APP_INSTALLATION";
  status: "ACTIVE" | "DISCONNECTED" | "ERROR";
  githubUserId: string;
  githubLogin: string;
  githubName: string | null;
  githubAvatarUrl: string | null;
  scopes: unknown;
  tokenExpiresAt: Date | null;
  lastValidatedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}): GitHubConnectionSummary {
  return {
    id: conn.id,
    connectionType: conn.connectionType,
    status: conn.status,
    githubUserId: conn.githubUserId,
    githubLogin: conn.githubLogin,
    githubName: conn.githubName,
    githubAvatarUrl: conn.githubAvatarUrl,
    scopes: Array.isArray(conn.scopes)
      ? conn.scopes.filter((s): s is string => typeof s === "string")
      : [],
    tokenExpiresAt: conn.tokenExpiresAt ? conn.tokenExpiresAt.toISOString() : null,
    lastValidatedAt: conn.lastValidatedAt ? conn.lastValidatedAt.toISOString() : null,
    errorMessage: conn.errorMessage,
    createdAt: conn.createdAt.toISOString(),
    updatedAt: conn.updatedAt.toISOString(),
  };
}

export async function getGitHubOverviewForUser(userId: string): Promise<GitHubOverviewPayload> {
  const [connection, installations] = await Promise.all([
    prisma.gitHubConnection.findFirst({
      where: { userId, status: { not: "DISCONNECTED" } },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.gitHubInstallation.findMany({
      where: { userId, deletedAt: null },
      include: { _count: { select: { repoLinks: true } } },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const mappedInstallations: GitHubInstallationSummary[] = installations.map((inst) => ({
    id: inst.id,
    installationId: inst.installationId,
    accountId: inst.accountId,
    accountLogin: inst.accountLogin,
    accountType: inst.accountType,
    repositorySelection: inst.repositorySelection,
    permissions:
      inst.permissions && typeof inst.permissions === "object" && !Array.isArray(inst.permissions)
        ? (inst.permissions as Record<string, string>)
        : {},
    events: Array.isArray(inst.events)
      ? inst.events.filter((e): e is string => typeof e === "string")
      : [],
    suspendedAt: inst.suspendedAt ? inst.suspendedAt.toISOString() : null,
    deletedAt: inst.deletedAt ? inst.deletedAt.toISOString() : null,
    linkedReposCount: inst._count.repoLinks,
    updatedAt: inst.updatedAt.toISOString(),
  }));

  return {
    config: getGitHubConfigStatus(),
    connection: connection ? toConnectionSummary(connection) : null,
    installations: mappedInstallations,
  };
}

export async function startGitHubOAuthForUser(
  userId: string,
  redirectPath?: string,
): Promise<{ authorizeUrl: string }> {
  if (!isGitHubOAuthConfigured()) {
    throw new AppError({
      message:
        "GitHub OAuth is not configured on the server (missing GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, or GITHUB_OAUTH_REDIRECT_URI).",
      statusCode: 503,
      code: "GITHUB_OAUTH_NOT_CONFIGURED",
    });
  }

  if (!isTokenEncryptionConfigured()) {
    throw new AppError({
      message: "GITHUB_TOKEN_ENCRYPTION_KEY must be configured before connecting a GitHub account.",
      statusCode: 503,
      code: "GITHUB_ENCRYPTION_NOT_CONFIGURED",
    });
  }

  const rawState = crypto.randomBytes(32).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = createPkceChallenge(codeVerifier);
  const encryptedVerifier = encryptGitHubSecret(codeVerifier, `github-oauth:${userId}`);

  await prisma.gitHubOAuthState.create({
    data: {
      userId,
      stateHash: hashOAuthState(rawState),
      codeVerifierCiphertext: encryptedVerifier.ciphertext,
      codeVerifierIv: encryptedVerifier.iv,
      codeVerifierAuthTag: encryptedVerifier.authTag,
      tokenKeyVersion: encryptedVerifier.keyVersion,
      redirectPath: redirectPath ?? "/settings",
      expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
    },
  });

  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", env.GITHUB_CLIENT_ID!);
  url.searchParams.set("redirect_uri", env.GITHUB_OAUTH_REDIRECT_URI!);
  url.searchParams.set("state", rawState);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("scope", "read:user");

  return { authorizeUrl: url.toString() };
}

export async function completeGitHubOAuthCallback(
  userId: string,
  input: { code: string; state: string },
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ connection: GitHubConnectionSummary; redirectPath: string }> {
  if (!isGitHubOAuthConfigured()) {
    throw new AppError({
      message: "GitHub OAuth is not configured on this server.",
      statusCode: 503,
      code: "GITHUB_OAUTH_NOT_CONFIGURED",
    });
  }

  const stateHash = hashOAuthState(input.state);
  const now = new Date();

  // Atomically claim the OAuth state row so replay or cross-user usage fails immediately
  const stateRecord = await prisma.gitHubOAuthState.findUnique({
    where: { stateHash },
  });

  if (!stateRecord || stateRecord.userId !== userId) {
    throw new AppError({
      message: "Invalid or unrecognized GitHub OAuth state.",
      statusCode: 400,
      code: "GITHUB_OAUTH_STATE_INVALID",
    });
  }

  if (stateRecord.consumedAt || stateRecord.expiresAt <= now) {
    throw new AppError({
      message:
        "GitHub OAuth state has expired or already been used. Please start authorization again.",
      statusCode: 400,
      code: "GITHUB_OAUTH_STATE_EXPIRED",
    });
  }

  const claimResult = await prisma.gitHubOAuthState.updateMany({
    where: {
      id: stateRecord.id,
      userId,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });

  if (claimResult.count !== 1) {
    throw new AppError({
      message: "GitHub OAuth state has already been consumed.",
      statusCode: 409,
      code: "GITHUB_OAUTH_STATE_REPLAY",
    });
  }

  const codeVerifier = decryptGitHubSecret(
    {
      ciphertext: stateRecord.codeVerifierCiphertext,
      iv: stateRecord.codeVerifierIv,
      authTag: stateRecord.codeVerifierAuthTag,
      keyVersion: stateRecord.tokenKeyVersion,
    },
    `github-oauth:${userId}`,
  );

  const tokenRes = await githubRequestJson<unknown>("https://github.com/login/oauth/access_token", {
    method: "POST",
    fetchImpl: options.fetchImpl,
    headers: { Accept: "application/json" },
    body: {
      client_id: env.GITHUB_CLIENT_ID!,
      client_secret: env.GITHUB_CLIENT_SECRET!,
      code: input.code,
      redirect_uri: env.GITHUB_OAUTH_REDIRECT_URI!,
      code_verifier: codeVerifier,
    },
    maxRetries: 0,
  });

  const parsedToken = githubOAuthTokenResponseSchema.safeParse(tokenRes.data);
  if (!parsedToken.success) {
    throw new AppError({
      message: "GitHub returned an invalid OAuth token exchange response.",
      statusCode: 502,
      code: "GITHUB_OAUTH_EXCHANGE_FAILED",
    });
  }

  const tokenData = parsedToken.data;
  if (tokenData.error || !tokenData.access_token) {
    throw new AppError({
      message:
        tokenData.error_description ??
        (tokenData.error
          ? `GitHub OAuth authorization error: ${tokenData.error}`
          : "GitHub OAuth token response did not contain an access token."),
      statusCode: 400,
      code: "GITHUB_OAUTH_EXCHANGE_FAILED",
    });
  }

  const userRes = await githubRequestJson<unknown>("https://api.github.com/user", {
    method: "GET",
    token: tokenData.access_token,
    fetchImpl: options.fetchImpl,
  });

  const parsedUser = githubUserResponseSchema.safeParse(userRes.data);
  if (!parsedUser.success) {
    throw new AppError({
      message: "GitHub returned an invalid authenticated user profile.",
      statusCode: 502,
      code: "GITHUB_USER_FETCH_FAILED",
    });
  }

  const aad = `github-token:${userId}`;
  const encryptedAccess = encryptGitHubSecret(tokenData.access_token, aad);
  const encryptedRefresh = tokenData.refresh_token
    ? encryptGitHubSecret(tokenData.refresh_token, aad)
    : null;

  const scopes = (tokenData.scope ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const tokenExpiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000)
    : null;
  const refreshTokenExpiresAt = tokenData.refresh_token_expires_in
    ? new Date(Date.now() + tokenData.refresh_token_expires_in * 1000)
    : null;

  const savedConnection = await prisma.gitHubConnection.upsert({
    where: {
      userId_githubUserId: {
        userId,
        githubUserId: String(parsedUser.data.id),
      },
    },
    create: {
      userId,
      connectionType: isGitHubAppConfigured() ? "GITHUB_APP_INSTALLATION" : "OAUTH",
      status: "ACTIVE",
      githubUserId: String(parsedUser.data.id),
      githubLogin: parsedUser.data.login,
      githubName: parsedUser.data.name ?? null,
      githubAvatarUrl: parsedUser.data.avatar_url ?? null,
      scopes,
      accessTokenCiphertext: encryptedAccess.ciphertext,
      accessTokenIv: encryptedAccess.iv,
      accessTokenAuthTag: encryptedAccess.authTag,
      refreshTokenCiphertext: encryptedRefresh?.ciphertext ?? null,
      refreshTokenIv: encryptedRefresh?.iv ?? null,
      refreshTokenAuthTag: encryptedRefresh?.authTag ?? null,
      tokenKeyVersion: encryptedAccess.keyVersion,
      tokenExpiresAt,
      refreshTokenExpiresAt,
      lastValidatedAt: now,
      errorMessage: null,
    },
    update: {
      connectionType: isGitHubAppConfigured() ? "GITHUB_APP_INSTALLATION" : "OAUTH",
      status: "ACTIVE",
      githubLogin: parsedUser.data.login,
      githubName: parsedUser.data.name ?? null,
      githubAvatarUrl: parsedUser.data.avatar_url ?? null,
      scopes,
      accessTokenCiphertext: encryptedAccess.ciphertext,
      accessTokenIv: encryptedAccess.iv,
      accessTokenAuthTag: encryptedAccess.authTag,
      refreshTokenCiphertext: encryptedRefresh?.ciphertext ?? null,
      refreshTokenIv: encryptedRefresh?.iv ?? null,
      refreshTokenAuthTag: encryptedRefresh?.authTag ?? null,
      tokenKeyVersion: encryptedAccess.keyVersion,
      tokenExpiresAt,
      refreshTokenExpiresAt,
      lastValidatedAt: now,
      errorMessage: null,
    },
  });

  // Sync user's accessible GitHub App installations (best effort — OAuth works even without an App installation)
  try {
    const instRes = await githubRequestJson<unknown>("https://api.github.com/user/installations", {
      method: "GET",
      token: tokenData.access_token,
      fetchImpl: options.fetchImpl,
    });
    const parsedInst = githubInstallationsResponseSchema.safeParse(instRes.data);
    if (parsedInst.success) {
      for (const inst of parsedInst.data.installations) {
        if (!inst.account) continue;
        await prisma.gitHubInstallation.upsert({
          where: { installationId: inst.id },
          create: {
            connectionId: savedConnection.id,
            userId,
            installationId: inst.id,
            accountId: String(inst.account.id),
            accountLogin: inst.account.login,
            accountType: inst.account.type,
            targetType: inst.target_type,
            repositorySelection: inst.repository_selection,
            permissions: inst.permissions,
            events: inst.events,
            suspendedAt: inst.suspended_at ? new Date(inst.suspended_at) : null,
            deletedAt: null,
          },
          update: {
            connectionId: savedConnection.id,
            userId,
            accountLogin: inst.account.login,
            repositorySelection: inst.repository_selection,
            permissions: inst.permissions,
            events: inst.events,
            suspendedAt: inst.suspended_at ? new Date(inst.suspended_at) : null,
            deletedAt: null,
          },
        });
      }
    }
  } catch (error) {
    logger.warn("Unable to sync GitHub user installations during OAuth callback", {
      userId,
      reason: error instanceof Error ? error.message : String(error),
    });
  }

  return {
    connection: toConnectionSummary(savedConnection),
    redirectPath: stateRecord.redirectPath ?? "/settings",
  };
}

export async function disconnectGitHubAccountForUser(
  userId: string,
): Promise<{ disconnected: boolean }> {
  const existing = await prisma.gitHubConnection.findMany({
    where: { userId, status: { not: "DISCONNECTED" } },
    select: { id: true },
  });

  if (existing.length === 0) {
    return { disconnected: false };
  }

  await prisma.$transaction(async (tx) => {
    await tx.gitHubConnection.updateMany({
      where: { userId },
      data: {
        status: "DISCONNECTED",
        accessTokenCiphertext: null,
        accessTokenIv: null,
        accessTokenAuthTag: null,
        refreshTokenCiphertext: null,
        refreshTokenIv: null,
        refreshTokenAuthTag: null,
        tokenExpiresAt: null,
        refreshTokenExpiresAt: null,
      },
    });

    await tx.gitHubRepoLink.updateMany({
      where: { ownerId: userId },
      data: {
        connectionId: null,
        autoReviewEnabled: false,
        autoPublishEnabled: false,
        syncStatus: "DISCONNECTED",
      },
    });
  });

  return { disconnected: true };
}

export async function getDecryptedUserAccessToken(
  userId: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<{
  connectionId: string;
  token: string;
}> {
  const connection = await prisma.gitHubConnection.findFirst({
    where: { userId, status: "ACTIVE" },
    orderBy: { updatedAt: "desc" },
  });

  if (
    !connection ||
    !connection.accessTokenCiphertext ||
    !connection.accessTokenIv ||
    !connection.accessTokenAuthTag
  ) {
    throw new AppError({
      message: "No active GitHub connection found. Connect your GitHub account in Settings first.",
      statusCode: 400,
      code: "GITHUB_NOT_CONNECTED",
    });
  }

  const aad = `github-token:${userId}`;
  const isNearExpiry =
    connection.tokenExpiresAt !== null &&
    connection.tokenExpiresAt.getTime() - Date.now() <= 120_000;

  if (
    isNearExpiry &&
    connection.refreshTokenCiphertext &&
    connection.refreshTokenIv &&
    connection.refreshTokenAuthTag &&
    isGitHubOAuthConfigured()
  ) {
    try {
      const refreshToken = decryptGitHubSecret(
        {
          ciphertext: connection.refreshTokenCiphertext,
          iv: connection.refreshTokenIv,
          authTag: connection.refreshTokenAuthTag,
          keyVersion: connection.tokenKeyVersion,
        },
        aad,
      );

      const refreshedRes = await githubRequestJson<unknown>(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          fetchImpl: options.fetchImpl,
          headers: { Accept: "application/json" },
          body: {
            client_id: env.GITHUB_CLIENT_ID!,
            client_secret: env.GITHUB_CLIENT_SECRET!,
            grant_type: "refresh_token",
            refresh_token: refreshToken,
          },
          maxRetries: 0,
        },
      );

      const parsedRefreshed = githubOAuthTokenResponseSchema.safeParse(refreshedRes.data);
      if (
        parsedRefreshed.success &&
        parsedRefreshed.data.access_token &&
        !parsedRefreshed.data.error
      ) {
        const nextAccess = encryptGitHubSecret(parsedRefreshed.data.access_token, aad);
        const nextRefresh = parsedRefreshed.data.refresh_token
          ? encryptGitHubSecret(parsedRefreshed.data.refresh_token, aad)
          : null;

        await prisma.gitHubConnection.update({
          where: { id: connection.id },
          data: {
            accessTokenCiphertext: nextAccess.ciphertext,
            accessTokenIv: nextAccess.iv,
            accessTokenAuthTag: nextAccess.authTag,
            ...(nextRefresh
              ? {
                  refreshTokenCiphertext: nextRefresh.ciphertext,
                  refreshTokenIv: nextRefresh.iv,
                  refreshTokenAuthTag: nextRefresh.authTag,
                }
              : {}),
            tokenKeyVersion: nextAccess.keyVersion,
            tokenExpiresAt: parsedRefreshed.data.expires_in
              ? new Date(Date.now() + parsedRefreshed.data.expires_in * 1000)
              : null,
            refreshTokenExpiresAt: parsedRefreshed.data.refresh_token_expires_in
              ? new Date(Date.now() + parsedRefreshed.data.refresh_token_expires_in * 1000)
              : connection.refreshTokenExpiresAt,
            lastValidatedAt: new Date(),
            errorMessage: null,
          },
        });

        return { connectionId: connection.id, token: parsedRefreshed.data.access_token };
      }
    } catch (refreshError) {
      logger.warn("GitHub OAuth token refresh failed; falling back to existing token or re-auth", {
        userId,
        reason: refreshError instanceof Error ? refreshError.message : String(refreshError),
      });
    }
  }

  const token = decryptGitHubSecret(
    {
      ciphertext: connection.accessTokenCiphertext,
      iv: connection.accessTokenIv,
      authTag: connection.accessTokenAuthTag,
      keyVersion: connection.tokenKeyVersion,
    },
    aad,
  );

  return { connectionId: connection.id, token };
}

export async function getInstallationAccessToken(
  githubInstallationId: number,
  options: { fetchImpl?: FetchLike; forceRefresh?: boolean } = {},
): Promise<string> {
  const cached = installationTokenCache.get(githubInstallationId);
  if (!options.forceRefresh && cached && cached.expiresAtMs - Date.now() > 60_000) {
    return cached.token;
  }

  const jwt = createGitHubAppJwt();
  const res = await githubRequestJson<unknown>(
    `https://api.github.com/app/installations/${githubInstallationId}/access_tokens`,
    {
      method: "POST",
      token: jwt,
      fetchImpl: options.fetchImpl,
      maxRetries: 1,
    },
  );

  const parsed = installationAccessTokenSchema.safeParse(res.data);
  if (!parsed.success) {
    throw new AppError({
      message: "GitHub App installation token exchange returned an unexpected payload.",
      statusCode: 502,
      code: "GITHUB_INSTALLATION_TOKEN_FAILED",
    });
  }

  const expiresAtMs = Date.parse(parsed.data.expires_at);
  installationTokenCache.set(githubInstallationId, {
    token: parsed.data.token,
    expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : Date.now() + 45 * 60 * 1000,
  });

  return parsed.data.token;
}

export function clearInstallationTokenCache(installationId?: number): void {
  if (typeof installationId === "number") {
    installationTokenCache.delete(installationId);
    return;
  }
  installationTokenCache.clear();
}

export async function resolveTokenForRepoLink(
  link: {
    ownerId: string;
    installationId: string | null;
    installation?: {
      installationId: number;
      deletedAt: Date | null;
      suspendedAt: Date | null;
    } | null;
  },
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ token: string; authType: "installation" | "oauth" }> {
  if (
    link.installation &&
    !link.installation.deletedAt &&
    !link.installation.suspendedAt &&
    isGitHubAppConfigured()
  ) {
    const token = await getInstallationAccessToken(link.installation.installationId, options);
    return { token, authType: "installation" };
  }

  const oauth = await getDecryptedUserAccessToken(link.ownerId);
  return { token: oauth.token, authType: "oauth" };
}
