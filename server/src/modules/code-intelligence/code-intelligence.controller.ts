import type {
  ApiSuccessResponse,
  CircularDependenciesPayload,
  CodeIntelligenceRunSummary,
  CodeIntelligenceSummary,
  CodeSymbolItem,
  DependencyGraphData,
  FileCodeIntelligencePayload,
  FileImpactPayload,
  PaginatedCodeDependencies,
  PaginatedCodeSymbols,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  getOwnedCodeIntelligenceStatus,
  getOwnedCodeIntelligenceSummary,
  getOwnedFileCodeIntelligence,
  getOwnedRepositoryCircularDependencies,
  getOwnedRepositoryDependencyGraph,
  getOwnedRepositoryFileImpact,
  getOwnedSymbolDetail,
  listOwnedRepositoryDependencies,
  listOwnedRepositorySymbols,
  triggerOwnedCodeIntelligenceAnalysis,
} from "./code-intelligence.service.js";
import {
  codeDependenciesQuerySchema,
  codeSymbolsQuerySchema,
  dependencyGraphQuerySchema,
  repoFileParamsSchema,
  repoParamSchema,
  repoSymbolParamsSchema,
} from "./code-intelligence.validation.js";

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

export async function getCodeIntelligenceSummaryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const summary = await getOwnedCodeIntelligenceSummary(userId, id);

  const responseBody: ApiSuccessResponse<CodeIntelligenceSummary> = {
    status: "success",
    data: summary,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getCodeIntelligenceStatusHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const statusPayload = await getOwnedCodeIntelligenceStatus(userId, id);

  const responseBody: ApiSuccessResponse<{
    repositoryId: string;
    latestRun: CodeIntelligenceRunSummary | null;
  }> = {
    status: "success",
    data: statusPayload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function triggerCodeIntelligenceAnalyzeHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const result = await triggerOwnedCodeIntelligenceAnalysis(userId, id);

  const responseBody: ApiSuccessResponse<{ run: CodeIntelligenceRunSummary }> = {
    status: "success",
    data: { run: result.run },
    timestamp: new Date().toISOString(),
  };

  res.status(result.alreadyRunning ? 200 : 202).json(responseBody);
}

export async function listSymbolsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = codeSymbolsQuerySchema.parse(req.query);

  const page = await listOwnedRepositorySymbols(userId, id, query);

  const responseBody: ApiSuccessResponse<PaginatedCodeSymbols> = {
    status: "success",
    data: page,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getSymbolDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, symbolId } = repoSymbolParamsSchema.parse(req.params);

  const symbol = await getOwnedSymbolDetail(userId, id, symbolId);

  const responseBody: ApiSuccessResponse<{ symbol: CodeSymbolItem }> = {
    status: "success",
    data: { symbol },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getFileSymbolsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, fileId } = repoFileParamsSchema.parse(req.params);

  const payload = await getOwnedFileCodeIntelligence(userId, id, fileId);

  const responseBody: ApiSuccessResponse<FileCodeIntelligencePayload> = {
    status: "success",
    data: payload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listDependenciesHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = codeDependenciesQuerySchema.parse(req.query);

  const page = await listOwnedRepositoryDependencies(userId, id, query);

  const responseBody: ApiSuccessResponse<PaginatedCodeDependencies> = {
    status: "success",
    data: page,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getDependencyGraphHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = dependencyGraphQuerySchema.parse(req.query);

  const graph = await getOwnedRepositoryDependencyGraph(userId, id, query);

  const responseBody: ApiSuccessResponse<DependencyGraphData> = {
    status: "success",
    data: graph,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getCircularDependenciesHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);

  const cycles = await getOwnedRepositoryCircularDependencies(userId, id);

  const responseBody: ApiSuccessResponse<CircularDependenciesPayload> = {
    status: "success",
    data: cycles,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getFileImpactHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, fileId } = repoFileParamsSchema.parse(req.params);

  const impact = await getOwnedRepositoryFileImpact(userId, id, fileId);

  const responseBody: ApiSuccessResponse<FileImpactPayload> = {
    status: "success",
    data: impact,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
