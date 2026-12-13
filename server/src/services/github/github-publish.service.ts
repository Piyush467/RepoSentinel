import type { Prisma } from "@prisma/client";
import type {
  GitHubMappedReviewComment,
  GitHubPrAnalysisSummary,
  GitHubPublishPreviewPayload,
} from "@reposentinel/shared";
import { z } from "zod";
import { env, prisma } from "../../config/index.js";
import { AppError } from "../../utils/app-error.js";
import { logger } from "../../utils/logger.js";
import { scrubSensitiveSecrets } from "../ai/index.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { githubRequestJson } from "./github-http.client.js";
import { resolveTokenForRepoLink } from "./github-oauth.service.js";
import { toGitHubPrAnalysisSummary } from "./github-pr.service.js";

const githubLivePrHeadSchema = z.object({
  number: z.number().int().positive(),
  state: z.enum(["open", "closed"]),
  head: z.object({
    sha: z.string().min(1),
  }),
});

const githubExistingCommentSchema = z.object({
  id: z.union([z.number().int(), z.string()]),
  path: z.string().optional(),
  line: z.number().int().nullable().optional(),
  original_line: z.number().int().nullable().optional(),
  commit_id: z.string().optional(),
  body: z.string().optional(),
});

const githubCreateReviewResponseSchema = z.object({
  id: z.union([z.number().int(), z.string()]),
  html_url: z.string().url().optional(),
  commit_id: z.string().optional(),
});

function buildCommentFingerprint(path: string, line: number, title: string): string {
  return `${path}:${line}:${title.trim().toLowerCase()}`;
}

export async function generatePublishPreviewForAnalysis(
  ownerId: string,
  repositoryId: string,
  prNumber: number,
  analysisId: string,
  options: { fetchImpl?: FetchLike; verifyLiveHead?: boolean } = {},
): Promise<GitHubPublishPreviewPayload> {
  const analysis = await prisma.gitHubPrAnalysis.findFirst({
    where: {
      id: analysisId,
      repositoryId,
      ownerId,
      pullRequest: { prNumber },
    },
    include: {
      repoLink: { include: { installation: true } },
      pullRequest: true,
    },
  });

  if (!analysis) {
    throw new AppError({
      message: "PR analysis record not found",
      statusCode: 404,
      code: "GITHUB_PR_ANALYSIS_NOT_FOUND",
    });
  }

  if (analysis.status !== "COMPLETED") {
    throw new AppError({
      message: `Cannot preview or publish analysis with status ${analysis.status}.`,
      statusCode: 400,
      code: "GITHUB_PR_ANALYSIS_NOT_READY",
    });
  }

  const mappedComments = Array.isArray(analysis.mappedComments)
    ? (analysis.mappedComments as unknown as GitHubMappedReviewComment[])
    : [];

  let stale = analysis.pullRequest.headSha !== analysis.headSha;
  let staleReason: string | null = stale
    ? `Pull request head moved from ${analysis.headSha.slice(0, 7)} to ${analysis.pullRequest.headSha.slice(0, 7)}.`
    : null;

  let skippedDuplicatesCount = 0;
  let eligibleComments = mappedComments;

  if (options.verifyLiveHead !== false) {
    const { token } = await resolveTokenForRepoLink(analysis.repoLink, options);
    const prBaseUrl = `https://api.github.com/repos/${encodeURIComponent(analysis.repoLink.githubOwner)}/${encodeURIComponent(analysis.repoLink.githubRepo)}/pulls/${analysis.pullRequest.prNumber}`;

    const livePrRes = await githubRequestJson<unknown>(prBaseUrl, {
      method: "GET",
      token,
      fetchImpl: options.fetchImpl,
    });
    const parsedLivePr = githubLivePrHeadSchema.safeParse(livePrRes.data);
    if (!parsedLivePr.success) {
      throw new AppError({
        message: "Unable to revalidate live PR head SHA from GitHub.",
        statusCode: 502,
        code: "GITHUB_PR_DETAIL_INVALID",
      });
    }

    if (parsedLivePr.data.head.sha !== analysis.headSha) {
      stale = true;
      staleReason = `Pull request head SHA changed on GitHub (${analysis.headSha.slice(0, 7)} -> ${parsedLivePr.data.head.sha.slice(0, 7)}). Re-run analysis on the latest commit before publishing.`;
      await prisma.gitHubPullRequest.update({
        where: { id: analysis.pullRequest.id },
        data: { headSha: parsedLivePr.data.head.sha },
      });
    } else if (parsedLivePr.data.state !== "open") {
      stale = true;
      staleReason = "Pull request is no longer open on GitHub.";
    }

    // Deduplicate against already-posted review comments on the same PR revision
    if (!stale && mappedComments.length > 0) {
      try {
        const existingCommentsRes = await githubRequestJson<unknown>(
          `${prBaseUrl}/comments?per_page=100`,
          {
            method: "GET",
            token,
            fetchImpl: options.fetchImpl,
          },
        );
        const parsedExisting = z
          .array(githubExistingCommentSchema)
          .safeParse(existingCommentsRes.data);
        if (parsedExisting.success) {
          const existingFingerprints = new Set<string>();
          for (const existing of parsedExisting.data) {
            if (existing.commit_id && existing.commit_id !== analysis.headSha) continue;
            const line = existing.line ?? existing.original_line;
            if (!existing.path || !line || !existing.body) continue;
            const rawHeader = /\[(?:CRITICAL|HIGH|MEDIUM|LOW|INFO)\]\s+([^\n]+)/.exec(
              existing.body,
            )?.[1];
            const titleLine = rawHeader
              ?.replace(/\*\*.*$/, "")
              .replace(/\s*\([A-Z_]+,\s*confidence\s+\d+%\)\s*$/i, "")
              .trim();
            if (titleLine) {
              existingFingerprints.add(buildCommentFingerprint(existing.path, line, titleLine));
            }
          }

          const deduped: GitHubMappedReviewComment[] = [];
          for (const c of mappedComments) {
            if (existingFingerprints.has(buildCommentFingerprint(c.path, c.line, c.title))) {
              skippedDuplicatesCount += 1;
            } else {
              deduped.push(c);
            }
          }
          eligibleComments = deduped;
        }
      } catch (err) {
        logger.warn("Unable to fetch existing PR comments for duplicate check", {
          analysisId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const summaryMarkdown =
    analysis.summaryMarkdown ??
    `RepoSentinel reviewed PR #${analysis.pullRequest.prNumber} at commit \`${analysis.headSha.slice(0, 7)}\`.`;

  const preview: GitHubPublishPreviewPayload = {
    prNumber: analysis.pullRequest.prNumber,
    headSha: analysis.headSha,
    stale,
    canPublish: !stale && analysis.publishStatus !== "PUBLISHED",
    staleReason,
    event: "COMMENT",
    summaryMarkdown,
    comments: eligibleComments,
    skippedDuplicatesCount,
    rejectedFindingsCount: analysis.rejectedFindingsCount,
  };

  await prisma.gitHubPrAnalysis.update({
    where: { id: analysis.id },
    data: {
      publishPreview: preview as unknown as Prisma.InputJsonValue,
    },
  });

  return preview;
}

export async function publishPullRequestAnalysisToGitHub(
  ownerId: string,
  repositoryId: string,
  prNumber: number,
  analysisId: string,
  options: {
    selectedFindingIds?: string[];
    fetchImpl?: FetchLike;
    skipDryRunGuard?: boolean;
  } = {},
): Promise<GitHubPrAnalysisSummary> {
  const analysis = await prisma.gitHubPrAnalysis.findFirst({
    where: {
      id: analysisId,
      repositoryId,
      ownerId,
      pullRequest: { prNumber },
    },
    include: {
      repoLink: { include: { installation: true } },
      pullRequest: true,
    },
  });

  if (!analysis) {
    throw new AppError({
      message: "PR analysis record not found",
      statusCode: 404,
      code: "GITHUB_PR_ANALYSIS_NOT_FOUND",
    });
  }

  if (analysis.status !== "COMPLETED") {
    throw new AppError({
      message: `Only COMPLETED PR analyses can be published (current status: ${analysis.status}).`,
      statusCode: 400,
      code: "GITHUB_PR_ANALYSIS_NOT_READY",
    });
  }

  if (analysis.publishStatus === "PUBLISHED" && analysis.publishedHeadSha === analysis.headSha) {
    throw new AppError({
      message: "This PR revision analysis has already been published to GitHub.",
      statusCode: 409,
      code: "GITHUB_PR_ALREADY_PUBLISHED",
    });
  }

  if (options.skipDryRunGuard !== true && analysis.repoLink.dryRunOnly) {
    // Explicit human publishing is allowed even when automation dryRunOnly=true,
    // because the caller explicitly posted confirmPublish: true via API; automatic publishing sets skipDryRunGuard=false.
  }

  const preview = await generatePublishPreviewForAnalysis(
    ownerId,
    repositoryId,
    prNumber,
    analysisId,
    { fetchImpl: options.fetchImpl, verifyLiveHead: true },
  );

  if (preview.stale) {
    throw new AppError({
      message:
        preview.staleReason ??
        "Pull request head SHA is stale. Re-run analysis on the latest commit before publishing.",
      statusCode: 409,
      code: "GITHUB_PR_STALE_HEAD",
    });
  }

  // Revalidate valid changed file lines persisted for this headSha before sending comments to GitHub
  const prFiles = await prisma.gitHubPullRequestFile.findMany({
    where: { pullRequestId: analysis.pullRequest.id, headSha: analysis.headSha },
    select: { filename: true, validRightLines: true },
  });
  const validLinesByPath = new Map<string, Set<number>>();
  for (const file of prFiles) {
    const arr = Array.isArray(file.validRightLines)
      ? file.validRightLines.filter((n): n is number => typeof n === "number")
      : [];
    validLinesByPath.set(file.filename, new Set(arr));
  }

  const selectedSet = options.selectedFindingIds ? new Set(options.selectedFindingIds) : null;
  const commentsToPublish = preview.comments
    .filter((c) => (!selectedSet ? true : selectedSet.has(c.findingId)))
    .filter((c) => validLinesByPath.get(c.path)?.has(c.line))
    .slice(0, 25);

  const clientUrl = env.CLIENT_URL.replace(/\/+$/, "");
  const analysisUrl = `${clientUrl}/repositories/${repositoryId}/pull-requests?pr=${analysis.pullRequest.prNumber}&analysis=${analysis.id}`;
  const fullSummaryBody = scrubSensitiveSecrets(
    `${preview.summaryMarkdown}\n\n[Inspect full analysis in RepoSentinel](${analysisUrl})`,
  );

  const { token } = await resolveTokenForRepoLink(analysis.repoLink, {
    fetchImpl: options.fetchImpl,
  });

  const publishUrl = `https://api.github.com/repos/${encodeURIComponent(analysis.repoLink.githubOwner)}/${encodeURIComponent(analysis.repoLink.githubRepo)}/pulls/${analysis.pullRequest.prNumber}/reviews`;

  try {
    const res = await githubRequestJson<unknown>(publishUrl, {
      method: "POST",
      token,
      fetchImpl: options.fetchImpl,
      maxRetries: 1,
      body: {
        commit_id: analysis.headSha,
        body: fullSummaryBody,
        event: "COMMENT",
        comments: commentsToPublish.map((c) => ({
          path: c.path,
          line: c.line,
          side: "RIGHT",
          body: scrubSensitiveSecrets(c.body),
        })),
      },
    });

    const parsedRes = githubCreateReviewResponseSchema.safeParse(res.data);
    if (!parsedRes.success) {
      throw new AppError({
        message: "GitHub PR review creation returned an unexpected payload.",
        statusCode: 502,
        code: "GITHUB_PUBLISH_INVALID_RESPONSE",
      });
    }

    const updated = await prisma.gitHubPrAnalysis.update({
      where: { id: analysis.id },
      data: {
        publishStatus: "PUBLISHED",
        publishedReviewId: String(parsedRes.data.id),
        publishedHeadSha: analysis.headSha,
        publishedAt: new Date(),
        publishPreview: {
          ...preview,
          canPublish: false,
          comments: commentsToPublish,
        } as unknown as Prisma.InputJsonValue,
      },
    });

    return toGitHubPrAnalysisSummary(updated);
  } catch (error) {
    const safeErr = scrubSensitiveSecrets(
      error instanceof Error ? error.message : String(error),
    ).slice(0, 400);
    await prisma.gitHubPrAnalysis.update({
      where: { id: analysis.id },
      data: {
        publishStatus: "FAILED",
        errorMessage: safeErr,
      },
    });
    throw error;
  }
}
