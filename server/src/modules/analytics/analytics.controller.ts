import type {
  AnalyticsActivityItem,
  ApiSuccessResponse,
  CodeReviewAnalyticsSummaryPayload,
  CodeReviewAnalyticsTrendsPayload,
  CrossRepoSecurityFindingRow,
  GlobalAnalyticsOverviewPayload,
  PaginationMeta,
  RepositoryAnalyticsHistoryPayload,
  RepositoryAnalyticsPayload,
  RepositoryHealthScore,
  SecurityAnalyticsSummaryPayload,
  SecurityAnalyticsTrendsPayload,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  getCodeReviewAnalyticsSummary,
  getCodeReviewAnalyticsTrends,
  getGlobalAnalyticsActivity,
  getGlobalAnalyticsOverview,
  getOwnedRepositoriesHealth,
  getOwnedRepositoryAnalytics,
  getOwnedRepositoryAnalyticsHistory,
  getSecurityAnalyticsSummary,
  getSecurityAnalyticsTrends,
  listSecurityAnalyticsFindings,
} from "./analytics.service.js";
import {
  analyticsActivityQuerySchema,
  analyticsFilterQuerySchema,
  repoParamSchema,
  securityAnalyticsFindingsQuerySchema,
} from "./analytics.validation.js";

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

export async function getGlobalOverviewHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const data = await getGlobalAnalyticsOverview(userId);
  const body: ApiSuccessResponse<GlobalAnalyticsOverviewPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getRepositoryHealthListHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const items = await getOwnedRepositoriesHealth(userId);
  const body: ApiSuccessResponse<{ items: RepositoryHealthScore[] }> = {
    status: "success",
    data: { items },
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getGlobalActivityHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { limit } = analyticsActivityQuerySchema.parse(req.query);
  const items = await getGlobalAnalyticsActivity(userId, limit);
  const body: ApiSuccessResponse<{ items: AnalyticsActivityItem[] }> = {
    status: "success",
    data: { items },
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getRepositoryAnalyticsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const data = await getOwnedRepositoryAnalytics(userId, id);
  const body: ApiSuccessResponse<RepositoryAnalyticsPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getRepositoryAnalyticsHistoryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const data = await getOwnedRepositoryAnalyticsHistory(userId, id);
  const body: ApiSuccessResponse<RepositoryAnalyticsHistoryPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getSecuritySummaryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const filter = analyticsFilterQuerySchema.parse(req.query);
  const data = await getSecurityAnalyticsSummary(userId, filter);
  const body: ApiSuccessResponse<SecurityAnalyticsSummaryPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getSecurityTrendsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const filter = analyticsFilterQuerySchema.parse(req.query);
  const data = await getSecurityAnalyticsTrends(userId, filter);
  const body: ApiSuccessResponse<SecurityAnalyticsTrendsPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getSecurityFindingsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const query = securityAnalyticsFindingsQuerySchema.parse(req.query);
  const data = await listSecurityAnalyticsFindings(userId, query);
  const body: ApiSuccessResponse<{
    items: CrossRepoSecurityFindingRow[];
    pagination: PaginationMeta;
  }> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getCodeReviewSummaryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const filter = analyticsFilterQuerySchema.parse(req.query);
  const data = await getCodeReviewAnalyticsSummary(userId, filter);
  const body: ApiSuccessResponse<CodeReviewAnalyticsSummaryPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}

export async function getCodeReviewTrendsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const filter = analyticsFilterQuerySchema.parse(req.query);
  const data = await getCodeReviewAnalyticsTrends(userId, filter);
  const body: ApiSuccessResponse<CodeReviewAnalyticsTrendsPayload> = {
    status: "success",
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(200).json(body);
}
