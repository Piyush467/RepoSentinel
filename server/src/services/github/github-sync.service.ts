import type { Prisma } from "@prisma/client";
import type {
  GitHubAccessibleRepoItem,
  GitHubAutomationPolicy,
  GitHubBranchMetadata,
  GitHubPrReviewEvent,
  GitHubRepoLinkSummary,
} from "@reposentinel/shared";
import { z } from "zod";
import { prisma } from "../../config/index.js";
import { AppError } from "../../utils/app-error.js";
import { enqueueRepositoryIngestionJob } from "../../queues/repository-ingestion.queue.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { isGitHubAppConfigured } from "./github-app-jwt.js";
import { githubRequestJson } from "./github-http.client.js";
import {
  getDecryptedUserAccessToken,
  getInstallationAccessToken,
  resolveTokenForRepoLink,
} from "./github-oauth.service.js";

const githubRepoApiSchema = z.object({
  id: z.union([z.number().int(), z.string()]),
  name: z.string().min(1),
  full_name: z.string().min(1),
  html_url: z.string().url(),
  description: z.string().nullable().optional(),
  default_branch: z.string().default("main"),
  private: z.boolean().default(false),
  pushed_at: z.string().nullable().optional(),
  owner: z.object({
    login: z.string().min(1),
  }),
});

const githubInstallationReposResponseSchema = z.object({
  total_count: z.number().int().optional(),
  repositories: z.array(githubRepoApiSchema).default([]),
});

const githubBranchSchema = z.object({
  name: z.string().min(1),
  protected: z.boolean().default(false),
  commit: z.object({
    sha: z.string().min(1),
  }),
});

export function toGitHubRepoLinkSummary(row: {
  id: string;
  repositoryId: string;
  githubRepoId: string;
  githubOwner: string;
  githubRepo: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  branches: unknown;
  lastSyncedAt: Date | null;
  lastSyncedCommitSha: string | null;
  syncStatus: string;
  syncError: string | null;
  installationId: string | null;
  connectionId: string | null;
  autoReviewEnabled: boolean;
  autoPublishEnabled: boolean;
  dryRunOnly: boolean;
  reviewOnEvents: unknown;
  maxFilesPerPr: number;
  createdAt: Date;
  updatedAt: Date;
}): GitHubRepoLinkSummary {
  const branches: GitHubBranchMetadata[] = Array.isArray(row.branches)
    ? row.branches.filter(
        (b): b is GitHubBranchMetadata =>
          Boolean(b) &&
          typeof b === "object" &&
          typeof (b as GitHubBranchMetadata).name === "string" &&
          typeof (b as GitHubBranchMetadata).sha === "string",
      )
    : [];

  const validEvents: GitHubPrReviewEvent[] = [
    "opened",
    "synchronize",
    "reopened",
    "ready_for_review",
  ];
  const reviewOnEvents = Array.isArray(row.reviewOnEvents)
    ? row.reviewOnEvents.filter(
        (e): e is GitHubPrReviewEvent =>
          typeof e === "string" && (validEvents as string[]).includes(e),
      )
    : (["opened", "synchronize", "reopened"] as GitHubPrReviewEvent[]);

  const automation: GitHubAutomationPolicy = {
    autoReviewEnabled: row.autoReviewEnabled,
    autoPublishEnabled: row.autoPublishEnabled,
    dryRunOnly: row.dryRunOnly,
    reviewOnEvents,
    maxFilesPerPr: row.maxFilesPerPr,
  };

  return {
    id: row.id,
    repositoryId: row.repositoryId,
    githubRepoId: row.githubRepoId,
    githubOwner: row.githubOwner,
    githubRepo: row.githubRepo,
    fullName: row.fullName,
    htmlUrl: row.htmlUrl,
    defaultBranch: row.defaultBranch,
    isPrivate: row.isPrivate,
    branches,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastSyncedCommitSha: row.lastSyncedCommitSha,
    syncStatus: row.syncStatus,
    syncError: row.syncError,
    installationId: row.installationId,
    connectionId: row.connectionId,
    automation,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repo = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      ownerId: true,
      name: true,
      fullName: true,
      sourceType: true,
      githubUrl: true,
      defaultBranch: true,
      commitSha: true,
    },
  });
  if (!repo) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }
  return repo;
}

export async function listAccessibleGitHubRepositories(
  userId: string,
  query: { page: number; limit: number },
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ items: GitHubAccessibleRepoItem[]; page: number; limit: number; hasMore: boolean }> {
  const installations = await prisma.gitHubInstallation.findMany({
    where: { userId, deletedAt: null, suspendedAt: null },
    orderBy: { updatedAt: "desc" },
  });

  const firstInst = installations[0];
  if (firstInst && isGitHubAppConfigured()) {
    const token = await getInstallationAccessToken(firstInst.installationId, options);
    const url = `https://api.github.com/installation/repositories?per_page=${query.limit}&page=${query.page}`;
    const res = await githubRequestJson<unknown>(url, {
      method: "GET",
      token,
      fetchImpl: options.fetchImpl,
    });
    const parsed = githubInstallationReposResponseSchema.safeParse(res.data);
    if (!parsed.success) {
      throw new AppError({
        message: "GitHub installation repositories endpoint returned unexpected data.",
        statusCode: 502,
        code: "GITHUB_REPOS_FETCH_FAILED",
      });
    }

    const items: GitHubAccessibleRepoItem[] = parsed.data.repositories.map((repo) => ({
      githubRepoId: String(repo.id),
      githubOwner: repo.owner.login,
      githubRepo: repo.name,
      fullName: repo.full_name,
      htmlUrl: repo.html_url,
      defaultBranch: repo.default_branch,
      isPrivate: repo.private,
      description: repo.description ?? null,
      installationId: firstInst.installationId,
      pushedAt: repo.pushed_at ?? null,
    }));

    return {
      items,
      page: query.page,
      limit: query.limit,
      hasMore: items.length >= query.limit,
    };
  }

  const { token } = await getDecryptedUserAccessToken(userId);
  const url = `https://api.github.com/user/repos?sort=updated&per_page=${query.limit}&page=${query.page}`;
  const res = await githubRequestJson<unknown>(url, {
    method: "GET",
    token,
    fetchImpl: options.fetchImpl,
  });

  const parsed = z.array(githubRepoApiSchema).safeParse(res.data);
  if (!parsed.success) {
    throw new AppError({
      message: "GitHub user repositories endpoint returned unexpected data.",
      statusCode: 502,
      code: "GITHUB_REPOS_FETCH_FAILED",
    });
  }

  const items: GitHubAccessibleRepoItem[] = parsed.data.map((repo) => ({
    githubRepoId: String(repo.id),
    githubOwner: repo.owner.login,
    githubRepo: repo.name,
    fullName: repo.full_name,
    htmlUrl: repo.html_url,
    defaultBranch: repo.default_branch,
    isPrivate: repo.private,
    description: repo.description ?? null,
    installationId: null,
    pushedAt: repo.pushed_at ?? null,
  }));

  return {
    items,
    page: query.page,
    limit: query.limit,
    hasMore: items.length >= query.limit,
  };
}

export async function getOwnedGitHubRepoLink(
  ownerId: string,
  repositoryId: string,
): Promise<GitHubRepoLinkSummary | null> {
  await assertOwnedRepository(ownerId, repositoryId);
  const link = await prisma.gitHubRepoLink.findFirst({
    where: { repositoryId, ownerId },
  });
  return link ? toGitHubRepoLinkSummary(link) : null;
}

export async function connectGitHubRepoToRepository(
  ownerId: string,
  repositoryId: string,
  input: { githubOwner: string; githubRepo: string; installationId?: number },
  options: { fetchImpl?: FetchLike } = {},
): Promise<GitHubRepoLinkSummary> {
  await assertOwnedRepository(ownerId, repositoryId);

  let installationRecord: { id: string; installationId: number } | null = null;
  let token: string;
  let connectionId: string | null = null;

  if (input.installationId) {
    const foundInst = await prisma.gitHubInstallation.findFirst({
      where: {
        installationId: input.installationId,
        userId: ownerId,
        deletedAt: null,
        suspendedAt: null,
      },
    });
    if (!foundInst) {
      throw new AppError({
        message: "GitHub installation not found or not owned by your account.",
        statusCode: 403,
        code: "GITHUB_INSTALLATION_FORBIDDEN",
      });
    }
    installationRecord = { id: foundInst.id, installationId: foundInst.installationId };
    connectionId = foundInst.connectionId;
    token = await getInstallationAccessToken(foundInst.installationId, options);
  } else {
    const autoInst = isGitHubAppConfigured()
      ? await prisma.gitHubInstallation.findFirst({
          where: {
            userId: ownerId,
            accountLogin: { equals: input.githubOwner, mode: "insensitive" },
            deletedAt: null,
            suspendedAt: null,
          },
          orderBy: { updatedAt: "desc" },
        })
      : null;

    if (autoInst) {
      installationRecord = { id: autoInst.id, installationId: autoInst.installationId };
      connectionId = autoInst.connectionId;
      token = await getInstallationAccessToken(autoInst.installationId, options);
    } else {
      const oauth = await getDecryptedUserAccessToken(ownerId, options);
      token = oauth.token;
      connectionId = oauth.connectionId;
    }
  }

  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(input.githubOwner)}/${encodeURIComponent(input.githubRepo)}`;
  const repoRes = await githubRequestJson<unknown>(repoUrl, {
    method: "GET",
    token,
    fetchImpl: options.fetchImpl,
  });

  const parsedRepo = githubRepoApiSchema.safeParse(repoRes.data);
  if (!parsedRepo.success) {
    throw new AppError({
      message: "GitHub repository metadata returned unexpected shape.",
      statusCode: 502,
      code: "GITHUB_REPO_METADATA_INVALID",
    });
  }

  const branchesRes = await githubRequestJson<unknown>(`${repoUrl}/branches?per_page=30`, {
    method: "GET",
    token,
    fetchImpl: options.fetchImpl,
  });
  const parsedBranches = z.array(githubBranchSchema).safeParse(branchesRes.data);
  const branchList: GitHubBranchMetadata[] = parsedBranches.success
    ? parsedBranches.data.map((b) => ({
        name: b.name,
        sha: b.commit.sha,
        protected: b.protected,
      }))
    : [];

  const defaultBranchMeta = branchList.find((b) => b.name === parsedRepo.data.default_branch);
  const now = new Date();

  const saved = await prisma.$transaction(async (tx) => {
    const link = await tx.gitHubRepoLink.upsert({
      where: { repositoryId },
      create: {
        repositoryId,
        ownerId,
        connectionId,
        installationId: installationRecord?.id ?? null,
        githubRepoId: String(parsedRepo.data.id),
        githubOwner: parsedRepo.data.owner.login,
        githubRepo: parsedRepo.data.name,
        fullName: parsedRepo.data.full_name,
        htmlUrl: parsedRepo.data.html_url,
        defaultBranch: parsedRepo.data.default_branch,
        isPrivate: parsedRepo.data.private,
        branches: branchList as unknown as Prisma.InputJsonValue,
        lastSyncedAt: now,
        lastSyncedCommitSha: defaultBranchMeta?.sha ?? null,
        syncStatus: "CONNECTED",
        syncError: null,
      },
      update: {
        connectionId,
        installationId: installationRecord?.id ?? null,
        githubRepoId: String(parsedRepo.data.id),
        githubOwner: parsedRepo.data.owner.login,
        githubRepo: parsedRepo.data.name,
        fullName: parsedRepo.data.full_name,
        htmlUrl: parsedRepo.data.html_url,
        defaultBranch: parsedRepo.data.default_branch,
        isPrivate: parsedRepo.data.private,
        branches: branchList as unknown as Prisma.InputJsonValue,
        lastSyncedAt: now,
        lastSyncedCommitSha: defaultBranchMeta?.sha ?? null,
        syncStatus: "CONNECTED",
        syncError: null,
      },
    });

    await tx.repository.update({
      where: { id: repositoryId },
      data: {
        githubOwner: parsedRepo.data.owner.login,
        githubRepo: parsedRepo.data.name,
        githubUrl: parsedRepo.data.html_url,
        defaultBranch: parsedRepo.data.default_branch,
      },
    });

    return link;
  });

  return toGitHubRepoLinkSummary(saved);
}

export async function syncGitHubRepoLink(
  ownerId: string,
  repositoryId: string,
  input: { reingest?: boolean } = {},
  options: { fetchImpl?: FetchLike } = {},
): Promise<GitHubRepoLinkSummary> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);
  const link = await prisma.gitHubRepoLink.findFirst({
    where: { repositoryId, ownerId },
    include: { installation: true },
  });

  if (!link) {
    throw new AppError({
      message: "This repository is not linked to a GitHub repository.",
      statusCode: 404,
      code: "GITHUB_REPO_LINK_NOT_FOUND",
    });
  }

  const { token } = await resolveTokenForRepoLink(link, options);
  const repoUrl = `https://api.github.com/repos/${encodeURIComponent(link.githubOwner)}/${encodeURIComponent(link.githubRepo)}`;

  const [repoRes, branchesRes] = await Promise.all([
    githubRequestJson<unknown>(repoUrl, { method: "GET", token, fetchImpl: options.fetchImpl }),
    githubRequestJson<unknown>(`${repoUrl}/branches?per_page=30`, {
      method: "GET",
      token,
      fetchImpl: options.fetchImpl,
    }),
  ]);

  const parsedRepo = githubRepoApiSchema.safeParse(repoRes.data);
  if (!parsedRepo.success) {
    throw new AppError({
      message: "Failed to parse refreshed GitHub repository metadata.",
      statusCode: 502,
      code: "GITHUB_REPO_METADATA_INVALID",
    });
  }

  const parsedBranches = z.array(githubBranchSchema).safeParse(branchesRes.data);
  const branchList: GitHubBranchMetadata[] = parsedBranches.success
    ? parsedBranches.data.map((b) => ({
        name: b.name,
        sha: b.commit.sha,
        protected: b.protected,
      }))
    : [];

  const defaultBranchMeta = branchList.find((b) => b.name === parsedRepo.data.default_branch);
  const latestSha = defaultBranchMeta?.sha ?? link.lastSyncedCommitSha;

  const updated = await prisma.gitHubRepoLink.update({
    where: { id: link.id },
    data: {
      defaultBranch: parsedRepo.data.default_branch,
      isPrivate: parsedRepo.data.private,
      htmlUrl: parsedRepo.data.html_url,
      branches: branchList as unknown as Prisma.InputJsonValue,
      lastSyncedAt: new Date(),
      lastSyncedCommitSha: latestSha,
      syncStatus: "SYNCED",
      syncError: null,
    },
  });

  if (input.reingest && !parsedRepo.data.private) {
    const createdJob = await prisma.repositoryIngestionJob.create({
      data: {
        repositoryId: repository.id,
        sourceType: "GITHUB",
        status: "PENDING",
        metadata: { syncRefresh: true, githubUrl: parsedRepo.data.html_url },
      },
    });
    const bullJobId = await enqueueRepositoryIngestionJob({
      repositoryId: repository.id,
      jobId: createdJob.id,
      sourceType: "GITHUB",
      githubUrl: parsedRepo.data.html_url,
    }).catch(() => null);
    if (bullJobId) {
      await prisma.repositoryIngestionJob.update({
        where: { id: createdJob.id },
        data: { bullJobId },
      });
    }
  }

  return toGitHubRepoLinkSummary(updated);
}

export async function updateGitHubRepoAutomationPolicy(
  ownerId: string,
  repositoryId: string,
  input: {
    autoReviewEnabled?: boolean;
    autoPublishEnabled?: boolean;
    dryRunOnly?: boolean;
    reviewOnEvents?: GitHubPrReviewEvent[];
    maxFilesPerPr?: number;
  },
): Promise<GitHubRepoLinkSummary> {
  await assertOwnedRepository(ownerId, repositoryId);
  const existing = await prisma.gitHubRepoLink.findFirst({
    where: { repositoryId, ownerId },
  });

  if (!existing) {
    throw new AppError({
      message: "Connect a GitHub repository before configuring PR automation.",
      statusCode: 404,
      code: "GITHUB_REPO_LINK_NOT_FOUND",
    });
  }

  // Safety invariant: if dryRunOnly is true, autoPublishEnabled stays false unless explicitly allowed
  const nextDryRunOnly = input.dryRunOnly ?? existing.dryRunOnly;
  const nextAutoPublish = nextDryRunOnly
    ? false
    : (input.autoPublishEnabled ?? existing.autoPublishEnabled);

  const updated = await prisma.gitHubRepoLink.update({
    where: { id: existing.id },
    data: {
      autoReviewEnabled: input.autoReviewEnabled ?? existing.autoReviewEnabled,
      dryRunOnly: nextDryRunOnly,
      autoPublishEnabled: nextAutoPublish,
      reviewOnEvents: input.reviewOnEvents ?? (existing.reviewOnEvents as string[]),
      maxFilesPerPr: input.maxFilesPerPr ?? existing.maxFilesPerPr,
    },
  });

  return toGitHubRepoLinkSummary(updated);
}

export async function disconnectGitHubRepoLink(
  ownerId: string,
  repositoryId: string,
): Promise<{ disconnected: boolean }> {
  await assertOwnedRepository(ownerId, repositoryId);
  const deleted = await prisma.gitHubRepoLink.deleteMany({
    where: { repositoryId, ownerId },
  });
  return { disconnected: deleted.count > 0 };
}
