import type {
  ApiSuccessResponse,
  GitHubAccessibleRepoItem,
  GitHubConnectionSummary,
  GitHubOverviewPayload,
  GitHubPrAnalysisSummary,
  GitHubPublishPreviewPayload,
  GitHubPullRequestDetailPayload,
  GitHubPullRequestSummary,
  GitHubRepoLinkSummary,
} from "@reposentinel/shared";
import {
  githubAccessibleReposQuerySchema,
  githubAutomationPolicyBodySchema,
  githubConnectRepoBodySchema,
  githubOAuthCallbackBodySchema,
  githubOAuthStartBodySchema,
  githubPrAnalysisParamSchema,
  githubPrNumberParamSchema,
  githubPublishReviewBodySchema,
  githubPullRequestsQuerySchema,
  githubSyncRepoBodySchema,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  cancelPullRequestAnalysis,
  completeGitHubOAuthCallback,
  connectGitHubRepoToRepository,
  disconnectGitHubAccountForUser,
  disconnectGitHubRepoLink,
  generatePrAnalysisPreview,
  getGitHubOverviewForUser,
  getOwnedGitHubRepoLink,
  getPullRequestDetailForRepository,
  listAccessibleGitHubRepositories,
  listPullRequestsForRepository,
  processGitHubWebhookEvent,
  publishPullRequestAnalysisToGitHub,
  queuePullRequestAnalysis,
  startGitHubOAuthForUser,
  syncGitHubRepoLink,
  updateGitHubRepoAutomationPolicy,
  type WebhookProcessResult,
} from "../../services/github/index.js";
import { AppError } from "../../utils/app-error.js";

const repoIdParamSchema = z.object({
  id: z.string().trim().min(1),
});

function requireAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError({
      message: "Authentication required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }
  return req.user.id;
}

export async function getGitHubOverviewHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const overview = await getGitHubOverviewForUser(userId);
  const body: ApiSuccessResponse<GitHubOverviewPayload> = {
    status: "success",
    data: overview,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function startGitHubOAuthHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const parsed = githubOAuthStartBodySchema.parse(req.body ?? {});
  const data = await startGitHubOAuthForUser(userId, parsed.redirectPath);
  const body: ApiSuccessResponse<{ authorizeUrl: string }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function completeGitHubOAuthHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const parsed = githubOAuthCallbackBodySchema.parse(req.body);
  const data = await completeGitHubOAuthCallback(userId, parsed);
  const body: ApiSuccessResponse<{ connection: GitHubConnectionSummary; redirectPath: string }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function disconnectGitHubAccountHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const data = await disconnectGitHubAccountForUser(userId);
  const body: ApiSuccessResponse<{ disconnected: boolean }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function listAccessibleGitHubReposHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const query = githubAccessibleReposQuerySchema.parse(req.query);
  const data = await listAccessibleGitHubRepositories(userId, query);
  const body: ApiSuccessResponse<{
    items: GitHubAccessibleRepoItem[];
    page: number;
    limit: number;
    hasMore: boolean;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function getRepoGitHubLinkHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const link = await getOwnedGitHubRepoLink(userId, id);
  const body: ApiSuccessResponse<{ link: GitHubRepoLinkSummary | null }> = {
    status: "success",
    data: { link },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function connectRepoGitHubLinkHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const input = githubConnectRepoBodySchema.parse(req.body);
  const link = await connectGitHubRepoToRepository(userId, id, input);
  const body: ApiSuccessResponse<{ link: GitHubRepoLinkSummary }> = {
    status: "success",
    data: { link },
    timestamp: new Date().toISOString(),
  };
  res.status(201).json(body);
}

export async function syncRepoGitHubHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const input = githubSyncRepoBodySchema.parse(req.body ?? {});
  const link = await syncGitHubRepoLink(userId, id, input);
  const body: ApiSuccessResponse<{ link: GitHubRepoLinkSummary }> = {
    status: "success",
    data: { link },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function updateRepoGitHubAutomationHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const input = githubAutomationPolicyBodySchema.parse(req.body);
  const link = await updateGitHubRepoAutomationPolicy(userId, id, input);
  const body: ApiSuccessResponse<{ link: GitHubRepoLinkSummary }> = {
    status: "success",
    data: { link },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function disconnectRepoGitHubHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const data = await disconnectGitHubRepoLink(userId, id);
  const body: ApiSuccessResponse<{ disconnected: boolean }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function listRepoPullRequestsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoIdParamSchema.parse(req.params);
  const query = githubPullRequestsQuerySchema.parse(req.query);
  const data = await listPullRequestsForRepository(userId, id, query);
  const body: ApiSuccessResponse<{
    link: GitHubRepoLinkSummary;
    items: GitHubPullRequestSummary[];
    page: number;
    limit: number;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function getRepoPullRequestDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, prNumber } = githubPrNumberParamSchema.parse(req.params);
  const refresh = req.query.refresh === "true";
  const data = await getPullRequestDetailForRepository(userId, id, prNumber, { refresh });
  const body: ApiSuccessResponse<GitHubPullRequestDetailPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function analyzeRepoPullRequestHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, prNumber } = githubPrNumberParamSchema.parse(req.params);
  const { analysis, deduplicated } = await queuePullRequestAnalysis({
    ownerId: userId,
    repositoryId: id,
    prNumber,
    triggerSource: "MANUAL",
  });
  const body: ApiSuccessResponse<{ analysis: GitHubPrAnalysisSummary; deduplicated: boolean }> = {
    status: "success",
    data: { analysis, deduplicated },
    timestamp: new Date().toISOString(),
  };
  res.status(deduplicated ? 200 : 202).json(body);
}

export async function cancelRepoPrAnalysisHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, prNumber, analysisId } = githubPrAnalysisParamSchema.parse(req.params);
  const analysis = await cancelPullRequestAnalysis(userId, id, prNumber, analysisId);
  const body: ApiSuccessResponse<{ analysis: GitHubPrAnalysisSummary }> = {
    status: "success",
    data: { analysis },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function previewRepoPrPublishHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, prNumber, analysisId } = githubPrAnalysisParamSchema.parse(req.params);
  const preview = await generatePrAnalysisPreview(userId, id, prNumber, analysisId);
  const body: ApiSuccessResponse<{ preview: GitHubPublishPreviewPayload }> = {
    status: "success",
    data: { preview },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function publishRepoPrAnalysisHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, prNumber, analysisId } = githubPrAnalysisParamSchema.parse(req.params);
  const parsedBody = githubPublishReviewBodySchema.parse(req.body);
  const analysis = await publishPullRequestAnalysisToGitHub(userId, id, prNumber, analysisId, {
    selectedFindingIds: parsedBody.selectedFindingIds,
  });
  const body: ApiSuccessResponse<{ analysis: GitHubPrAnalysisSummary }> = {
    status: "success",
    data: { analysis },
    timestamp: new Date().toISOString(),
  };
  res.json(body);
}

export async function handleGitHubWebhookPost(req: Request, res: Response): Promise<void> {
  const rawReq = req as Request & { rawBody?: Buffer };
  const rawBody =
    rawReq.rawBody ??
    Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}), "utf8");

  const result = await processGitHubWebhookEvent({
    rawBody,
    signatureHeader: req.header("x-hub-signature-256"),
    eventHeader: req.header("x-github-event"),
    deliveryIdHeader: req.header("x-github-delivery"),
  });

  const body: ApiSuccessResponse<WebhookProcessResult> = {
    status: "success",
    data: result,
    timestamp: new Date().toISOString(),
  };
  res.status(result.outcome === "DUPLICATE" ? 200 : 202).json(body);
}
