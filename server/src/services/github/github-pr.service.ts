import path from "node:path";
import type { Prisma } from "@prisma/client";
import type {
  GitHubMappedReviewComment,
  GitHubPrAnalysisSummary,
  GitHubPrFileStatus,
  GitHubPrState,
  GitHubPublishPreviewPayload,
  GitHubPullRequestDetailPayload,
  GitHubPullRequestFileItem,
  GitHubPullRequestSummary,
  GitHubRejectedPrFinding,
  GitHubRepoLinkSummary,
} from "@reposentinel/shared";
import { z } from "zod";
import { env, prisma } from "../../config/index.js";
import { AppError } from "../../utils/app-error.js";
import { scrubSensitiveSecrets } from "../ai/index.js";
import { isSensitiveFilePath } from "../rag/index.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { githubRequestJson } from "./github-http.client.js";
import { resolveTokenForRepoLink } from "./github-oauth.service.js";
import { toGitHubRepoLinkSummary } from "./github-sync.service.js";

const githubPullRequestApiSchema = z.object({
  id: z.union([z.number().int(), z.string()]),
  number: z.number().int().positive(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean().default(false),
  merged_at: z.string().nullable().optional(),
  html_url: z.string().url(),
  changed_files: z.number().int().nonnegative().optional(),
  additions: z.number().int().nonnegative().optional(),
  deletions: z.number().int().nonnegative().optional(),
  user: z
    .object({
      login: z.string().min(1),
    })
    .nullable(),
  base: z.object({
    ref: z.string().min(1),
    sha: z.string().min(1),
  }),
  head: z.object({
    ref: z.string().min(1),
    sha: z.string().min(1),
  }),
});

const githubPrFileApiSchema = z.object({
  filename: z.string().min(1),
  previous_filename: z.string().nullable().optional(),
  status: z.enum(["added", "modified", "removed", "renamed", "copied", "changed"]),
  additions: z.number().int().nonnegative().default(0),
  deletions: z.number().int().nonnegative().default(0),
  changes: z.number().int().nonnegative().default(0),
  patch: z.string().optional(),
});

const githubContentApiSchema = z.object({
  type: z.string(),
  encoding: z.string().optional(),
  content: z.string().optional(),
  size: z.number().int().nonnegative().optional(),
});

export function mapPrState(pr: {
  state: "open" | "closed";
  merged_at?: string | null;
}): GitHubPrState {
  if (pr.merged_at) return "MERGED";
  return pr.state === "open" ? "OPEN" : "CLOSED";
}

export function mapPrFileStatus(
  status: "added" | "modified" | "removed" | "renamed" | "copied" | "changed",
): GitHubPrFileStatus {
  switch (status) {
    case "added":
      return "ADDED";
    case "modified":
      return "MODIFIED";
    case "removed":
      return "REMOVED";
    case "renamed":
      return "RENAMED";
    case "copied":
      return "COPIED";
    default:
      return "CHANGED";
  }
}

/**
 * Parses unified diff hunks (`@@ -oldStart,oldLen +newStart,newLen @@`) to extract
 * exact 1-based right-side (head commit) line numbers eligible for inline GitHub PR comments.
 */
export function parseUnifiedDiffRightLines(patchText: string | null | undefined): number[] {
  if (!patchText) return [];
  const validLines = new Set<number>();
  const lines = patchText.split("\n");
  let currentRightLine = 0;
  let inHunk = false;

  for (const rawLine of lines) {
    const hunkMatch = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(rawLine);
    if (hunkMatch && hunkMatch[1]) {
      currentRightLine = Number.parseInt(hunkMatch[1], 10);
      inHunk = true;
      continue;
    }

    if (!inHunk) continue;
    if (rawLine.startsWith("\\ No newline")) continue;

    if (rawLine.startsWith("+")) {
      validLines.add(currentRightLine);
      currentRightLine += 1;
    } else if (rawLine.startsWith("-")) {
      // Left-side deletion does not increment right-side line counter
    } else {
      // Context line present in diff hunk on right side
      validLines.add(currentRightLine);
      currentRightLine += 1;
    }
  }

  return Array.from(validLines).sort((a, b) => a - b);
}

export function detectLanguageFromPath(relativePath: string): string {
  const ext = path.extname(relativePath).toLowerCase();
  const map: Record<string, string> = {
    ".ts": "typescript",
    ".tsx": "tsx",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".py": "python",
    ".go": "go",
    ".java": "java",
    ".json": "json",
    ".md": "markdown",
    ".yml": "yaml",
    ".yaml": "yaml",
  };
  return map[ext] ?? "text";
}

export function toGitHubPrAnalysisSummary(row: {
  id: string;
  repoLinkId: string;
  pullRequestId: string;
  repositoryId: string;
  codeReviewId: string | null;
  headSha: string;
  triggerSource: string;
  webhookDeliveryId: string | null;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  publishStatus: "NOT_PUBLISHED" | "DRY_RUN_READY" | "PUBLISHED" | "FAILED";
  totalChangedFiles: number;
  analyzedFilesCount: number;
  mappedFindingsCount: number;
  rejectedFindingsCount: number;
  summaryMarkdown: string | null;
  mappedComments: unknown;
  rejectedFindings: unknown;
  publishPreview: unknown;
  publishedReviewId: string | null;
  publishedHeadSha: string | null;
  publishedAt: Date | null;
  errorMessage: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): GitHubPrAnalysisSummary {
  return {
    id: row.id,
    repoLinkId: row.repoLinkId,
    pullRequestId: row.pullRequestId,
    repositoryId: row.repositoryId,
    codeReviewId: row.codeReviewId,
    headSha: row.headSha,
    triggerSource: row.triggerSource,
    webhookDeliveryId: row.webhookDeliveryId,
    status: row.status,
    publishStatus: row.publishStatus,
    totalChangedFiles: row.totalChangedFiles,
    analyzedFilesCount: row.analyzedFilesCount,
    mappedFindingsCount: row.mappedFindingsCount,
    rejectedFindingsCount: row.rejectedFindingsCount,
    summaryMarkdown: row.summaryMarkdown,
    mappedComments: Array.isArray(row.mappedComments)
      ? (row.mappedComments as GitHubMappedReviewComment[])
      : [],
    rejectedFindings: Array.isArray(row.rejectedFindings)
      ? (row.rejectedFindings as GitHubRejectedPrFinding[])
      : [],
    publishPreview:
      row.publishPreview && typeof row.publishPreview === "object"
        ? (row.publishPreview as GitHubPublishPreviewPayload)
        : null,
    publishedReviewId: row.publishedReviewId,
    publishedHeadSha: row.publishedHeadSha,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toGitHubPullRequestSummary(row: {
  id: string;
  repoLinkId: string;
  repositoryId: string;
  prNumber: number;
  githubPrId: string;
  title: string;
  state: GitHubPrState;
  isDraft: boolean;
  authorLogin: string;
  baseBranch: string;
  baseSha: string;
  headBranch: string;
  headSha: string;
  htmlUrl: string;
  changedFilesCount: number;
  additions: number;
  deletions: number;
  lastFetchedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  analyses?: Array<Parameters<typeof toGitHubPrAnalysisSummary>[0]>;
}): GitHubPullRequestSummary {
  const latest = row.analyses && row.analyses.length > 0 ? row.analyses[0] : null;
  return {
    id: row.id,
    repoLinkId: row.repoLinkId,
    repositoryId: row.repositoryId,
    prNumber: row.prNumber,
    githubPrId: row.githubPrId,
    title: row.title,
    state: row.state,
    isDraft: row.isDraft,
    authorLogin: row.authorLogin,
    baseBranch: row.baseBranch,
    baseSha: row.baseSha,
    headBranch: row.headBranch,
    headSha: row.headSha,
    htmlUrl: row.htmlUrl,
    changedFilesCount: row.changedFilesCount,
    additions: row.additions,
    deletions: row.deletions,
    lastFetchedAt: row.lastFetchedAt ? row.lastFetchedAt.toISOString() : null,
    latestAnalysis: latest ? toGitHubPrAnalysisSummary(latest) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function getOwnedRepoLinkWithInstallation(ownerId: string, repositoryId: string) {
  const link = await prisma.gitHubRepoLink.findFirst({
    where: { repositoryId, ownerId },
    include: { installation: true },
  });
  if (!link) {
    throw new AppError({
      message: "GitHub integration is not linked for this repository.",
      statusCode: 404,
      code: "GITHUB_REPO_LINK_NOT_FOUND",
    });
  }
  return link;
}

export async function listPullRequestsForRepository(
  ownerId: string,
  repositoryId: string,
  query: { state: "open" | "closed" | "all"; page: number; limit: number; refresh: boolean },
  options: { fetchImpl?: FetchLike } = {},
): Promise<{
  link: GitHubRepoLinkSummary;
  items: GitHubPullRequestSummary[];
  page: number;
  limit: number;
}> {
  const link = await getOwnedRepoLinkWithInstallation(ownerId, repositoryId);

  const cachedCount = await prisma.gitHubPullRequest.count({
    where: { repoLinkId: link.id },
  });

  if (query.refresh || cachedCount === 0) {
    const { token } = await resolveTokenForRepoLink(link, options);
    const url = `https://api.github.com/repos/${encodeURIComponent(link.githubOwner)}/${encodeURIComponent(link.githubRepo)}/pulls?state=${query.state}&sort=updated&direction=desc&per_page=${query.limit}&page=${query.page}`;
    const res = await githubRequestJson<unknown>(url, {
      method: "GET",
      token,
      fetchImpl: options.fetchImpl,
    });

    const parsed = z.array(githubPullRequestApiSchema).safeParse(res.data);
    if (!parsed.success) {
      throw new AppError({
        message: "GitHub pull requests API returned unexpected data.",
        statusCode: 502,
        code: "GITHUB_PR_LIST_INVALID",
      });
    }

    const now = new Date();
    for (const pr of parsed.data) {
      await prisma.gitHubPullRequest.upsert({
        where: {
          repoLinkId_prNumber: {
            repoLinkId: link.id,
            prNumber: pr.number,
          },
        },
        create: {
          repoLinkId: link.id,
          repositoryId,
          prNumber: pr.number,
          githubPrId: String(pr.id),
          title: scrubSensitiveSecrets(pr.title).slice(0, 300),
          state: mapPrState(pr),
          isDraft: pr.draft,
          authorLogin: pr.user?.login ?? "unknown",
          baseBranch: pr.base.ref,
          baseSha: pr.base.sha,
          headBranch: pr.head.ref,
          headSha: pr.head.sha,
          htmlUrl: pr.html_url,
          changedFilesCount: pr.changed_files ?? 0,
          additions: pr.additions ?? 0,
          deletions: pr.deletions ?? 0,
          lastFetchedAt: now,
        },
        update: {
          title: scrubSensitiveSecrets(pr.title).slice(0, 300),
          state: mapPrState(pr),
          isDraft: pr.draft,
          authorLogin: pr.user?.login ?? "unknown",
          baseBranch: pr.base.ref,
          baseSha: pr.base.sha,
          headBranch: pr.head.ref,
          headSha: pr.head.sha,
          htmlUrl: pr.html_url,
          ...(typeof pr.changed_files === "number" ? { changedFilesCount: pr.changed_files } : {}),
          ...(typeof pr.additions === "number" ? { additions: pr.additions } : {}),
          ...(typeof pr.deletions === "number" ? { deletions: pr.deletions } : {}),
          lastFetchedAt: now,
        },
      });
    }
  }

  const whereState: Prisma.GitHubPullRequestWhereInput =
    query.state === "open"
      ? { state: "OPEN" }
      : query.state === "closed"
        ? { state: { in: ["CLOSED", "MERGED"] } }
        : {};

  const rows = await prisma.gitHubPullRequest.findMany({
    where: {
      repoLinkId: link.id,
      ...whereState,
    },
    include: {
      analyses: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
    orderBy: [{ updatedAt: "desc" }, { prNumber: "desc" }],
    skip: (query.page - 1) * query.limit,
    take: query.limit,
  });

  return {
    link: toGitHubRepoLinkSummary(link),
    items: rows.map((row) => toGitHubPullRequestSummary(row)),
    page: query.page,
    limit: query.limit,
  };
}

export async function syncAndLoadPullRequestFiles(
  link: {
    id: string;
    repositoryId: string;
    ownerId: string;
    githubOwner: string;
    githubRepo: string;
    maxFilesPerPr: number;
    installationId: string | null;
    installation?: {
      installationId: number;
      deletedAt: Date | null;
      suspendedAt: Date | null;
    } | null;
  },
  prNumber: number,
  options: { fetchImpl?: FetchLike } = {},
) {
  const { token } = await resolveTokenForRepoLink(link, options);
  const prUrl = `https://api.github.com/repos/${encodeURIComponent(link.githubOwner)}/${encodeURIComponent(link.githubRepo)}/pulls/${prNumber}`;
  const prRes = await githubRequestJson<unknown>(prUrl, {
    method: "GET",
    token,
    fetchImpl: options.fetchImpl,
  });

  const parsedPr = githubPullRequestApiSchema.safeParse(prRes.data);
  if (!parsedPr.success) {
    throw new AppError({
      message: "GitHub Pull Request detail response was invalid.",
      statusCode: 502,
      code: "GITHUB_PR_DETAIL_INVALID",
    });
  }

  const maxFiles = Math.min(link.maxFilesPerPr, env.GITHUB_PR_MAX_FILES);
  const filesUrl = `${prUrl}/files?per_page=${Math.min(100, Math.max(30, maxFiles))}&page=1`;
  const filesRes = await githubRequestJson<unknown>(filesUrl, {
    method: "GET",
    token,
    fetchImpl: options.fetchImpl,
  });

  const parsedFiles = z.array(githubPrFileApiSchema).safeParse(filesRes.data);
  if (!parsedFiles.success) {
    throw new AppError({
      message: "GitHub Pull Request changed files response was invalid.",
      statusCode: 502,
      code: "GITHUB_PR_FILES_INVALID",
    });
  }

  const now = new Date();
  const prRecord = await prisma.gitHubPullRequest.upsert({
    where: {
      repoLinkId_prNumber: {
        repoLinkId: link.id,
        prNumber: parsedPr.data.number,
      },
    },
    create: {
      repoLinkId: link.id,
      repositoryId: link.repositoryId,
      prNumber: parsedPr.data.number,
      githubPrId: String(parsedPr.data.id),
      title: scrubSensitiveSecrets(parsedPr.data.title).slice(0, 300),
      state: mapPrState(parsedPr.data),
      isDraft: parsedPr.data.draft,
      authorLogin: parsedPr.data.user?.login ?? "unknown",
      baseBranch: parsedPr.data.base.ref,
      baseSha: parsedPr.data.base.sha,
      headBranch: parsedPr.data.head.ref,
      headSha: parsedPr.data.head.sha,
      htmlUrl: parsedPr.data.html_url,
      changedFilesCount: parsedPr.data.changed_files ?? parsedFiles.data.length,
      additions: parsedPr.data.additions ?? 0,
      deletions: parsedPr.data.deletions ?? 0,
      lastFetchedAt: now,
    },
    update: {
      title: scrubSensitiveSecrets(parsedPr.data.title).slice(0, 300),
      state: mapPrState(parsedPr.data),
      isDraft: parsedPr.data.draft,
      authorLogin: parsedPr.data.user?.login ?? "unknown",
      baseBranch: parsedPr.data.base.ref,
      baseSha: parsedPr.data.base.sha,
      headBranch: parsedPr.data.head.ref,
      headSha: parsedPr.data.head.sha,
      htmlUrl: parsedPr.data.html_url,
      changedFilesCount: parsedPr.data.changed_files ?? parsedFiles.data.length,
      additions: parsedPr.data.additions ?? 0,
      deletions: parsedPr.data.deletions ?? 0,
      lastFetchedAt: now,
    },
  });

  const boundedFiles = parsedFiles.data.slice(0, maxFiles);
  for (const file of boundedFiles) {
    const isSensitive = isSensitiveFilePath(file.filename).sensitive;
    const rawPatch = isSensitive ? "[Sensitive file diff omitted]" : (file.patch ?? null);
    const truncated = Boolean(rawPatch && rawPatch.length > env.GITHUB_PR_MAX_PATCH_CHARS);
    const boundedPatch = rawPatch
      ? scrubSensitiveSecrets(rawPatch.slice(0, env.GITHUB_PR_MAX_PATCH_CHARS))
      : null;
    const validRightLines = isSensitive ? [] : parseUnifiedDiffRightLines(file.patch);

    await prisma.gitHubPullRequestFile.upsert({
      where: {
        pullRequestId_headSha_filename: {
          pullRequestId: prRecord.id,
          headSha: prRecord.headSha,
          filename: file.filename,
        },
      },
      create: {
        pullRequestId: prRecord.id,
        headSha: prRecord.headSha,
        filename: file.filename,
        previousFilename: file.previous_filename ?? null,
        status: mapPrFileStatus(file.status),
        additions: file.additions,
        deletions: file.deletions,
        changes: file.changes,
        patchTruncated: truncated,
        patchText: boundedPatch,
        validRightLines,
      },
      update: {
        previousFilename: file.previous_filename ?? null,
        status: mapPrFileStatus(file.status),
        additions: file.additions,
        deletions: file.deletions,
        changes: file.changes,
        patchTruncated: truncated,
        patchText: boundedPatch,
        validRightLines,
      },
    });
  }

  return { prRecord, token };
}

export async function getPullRequestDetailForRepository(
  ownerId: string,
  repositoryId: string,
  prNumber: number,
  options: { fetchImpl?: FetchLike; refresh?: boolean } = {},
): Promise<GitHubPullRequestDetailPayload> {
  const link = await getOwnedRepoLinkWithInstallation(ownerId, repositoryId);

  let prRecord = await prisma.gitHubPullRequest.findUnique({
    where: {
      repoLinkId_prNumber: {
        repoLinkId: link.id,
        prNumber,
      },
    },
  });

  if (!prRecord || options.refresh) {
    const synced = await syncAndLoadPullRequestFiles(link, prNumber, options);
    prRecord = synced.prRecord;
  } else {
    const filesCount = await prisma.gitHubPullRequestFile.count({
      where: { pullRequestId: prRecord.id, headSha: prRecord.headSha },
    });
    if (filesCount === 0) {
      const synced = await syncAndLoadPullRequestFiles(link, prNumber, options);
      prRecord = synced.prRecord;
    }
  }

  const [files, analyses] = await Promise.all([
    prisma.gitHubPullRequestFile.findMany({
      where: { pullRequestId: prRecord.id, headSha: prRecord.headSha },
      orderBy: { filename: "asc" },
    }),
    prisma.gitHubPrAnalysis.findMany({
      where: { pullRequestId: prRecord.id, ownerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const mappedFiles: GitHubPullRequestFileItem[] = files.map((f) => ({
    id: f.id,
    headSha: f.headSha,
    filename: f.filename,
    previousFilename: f.previousFilename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    changes: f.changes,
    patchTruncated: f.patchTruncated,
    patchText: f.patchText,
    validRightLines: Array.isArray(f.validRightLines)
      ? f.validRightLines.filter((n): n is number => typeof n === "number")
      : [],
  }));

  return {
    pullRequest: toGitHubPullRequestSummary({ ...prRecord, analyses }),
    files: mappedFiles,
    analyses: analyses.map(toGitHubPrAnalysisSummary),
  };
}

export async function fetchGitHubFileLinesAtSha(params: {
  owner: string;
  repo: string;
  filePath: string;
  refSha: string;
  token: string;
  fetchImpl?: FetchLike;
}): Promise<string[] | null> {
  if (isSensitiveFilePath(params.filePath).sensitive) {
    return null;
  }
  const encodedPath = params.filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = `https://api.github.com/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(params.refSha)}`;

  try {
    const res = await githubRequestJson<unknown>(url, {
      method: "GET",
      token: params.token,
      fetchImpl: params.fetchImpl,
      maxRetries: 1,
    });
    const parsed = githubContentApiSchema.safeParse(res.data);
    if (!parsed.success || parsed.data.type !== "file" || !parsed.data.content) {
      return null;
    }
    if ((parsed.data.size ?? 0) > 200_000) {
      return null;
    }
    const decoded =
      parsed.data.encoding === "base64"
        ? Buffer.from(parsed.data.content.replace(/\n/g, ""), "base64").toString("utf8")
        : parsed.data.content;
    return decoded.split(/\r?\n/);
  } catch {
    return null;
  }
}
