import type {
  ApiSuccessResponse,
  PaginatedCodeChunks,
  RagIndexingHealthPayload,
  RepositoryIndexingOverviewPayload,
  RepositorySearchPayload,
  IndexingRunSummary,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  getOwnedRagHealth,
  getOwnedRepositoryIndexingOverview,
  listOwnedRepositoryChunks,
  searchOwnedRepository,
  triggerOwnedRepositoryIndexing,
} from "./rag.service.js";
import { chunksQuerySchema, ragSearchRequestSchema, repoParamSchema } from "./rag.validation.js";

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

export async function triggerIndexingHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const result = await triggerOwnedRepositoryIndexing(userId, id);

  const responseBody: ApiSuccessResponse<{ run: IndexingRunSummary }> = {
    status: "success",
    data: { run: result.run },
    timestamp: new Date().toISOString(),
  };

  res.status(result.alreadyRunning ? 200 : 202).json(responseBody);
}

export async function getIndexingOverviewHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const overview = await getOwnedRepositoryIndexingOverview(userId, id);

  const responseBody: ApiSuccessResponse<RepositoryIndexingOverviewPayload> = {
    status: "success",
    data: overview,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function searchRepositoryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const body = ragSearchRequestSchema.parse(req.body);
  const searchPayload = await searchOwnedRepository(userId, id, body);

  const responseBody: ApiSuccessResponse<RepositorySearchPayload> = {
    status: "success",
    data: searchPayload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listChunksHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = chunksQuerySchema.parse(req.query);
  const page = await listOwnedRepositoryChunks(userId, id, query);

  const responseBody: ApiSuccessResponse<PaginatedCodeChunks> = {
    status: "success",
    data: page,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getRagHealthHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const health = await getOwnedRagHealth(userId, id);

  const responseBody: ApiSuccessResponse<RagIndexingHealthPayload> = {
    status: "success",
    data: health,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
