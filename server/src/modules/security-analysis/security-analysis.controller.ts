import type {
  ApiSuccessResponse,
  PaginatedScanFindings,
  QualitySummaryPayload,
  RepositoryScanSummary,
  ScanFindingItem,
  SecuritySummaryPayload,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  getOwnedFindingDetail,
  getOwnedQualitySummary,
  getOwnedRepositoryScanDetail,
  getOwnedSecuritySummary,
  listOwnedRepositoryFindings,
  listOwnedRepositoryScans,
  triggerOwnedRepositoryScan,
  updateOwnedFindingStatus,
} from "./security-analysis.service.js";
import {
  findingsQuerySchema,
  repoFindingParamsSchema,
  repoParamSchema,
  repoScanParamsSchema,
  updateFindingStatusBodySchema,
} from "./security-analysis.validation.js";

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

export async function triggerScanHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const result = await triggerOwnedRepositoryScan(userId, id);

  const responseBody: ApiSuccessResponse<{ scan: RepositoryScanSummary }> = {
    status: "success",
    data: { scan: result.scan },
    timestamp: new Date().toISOString(),
  };

  res.status(result.alreadyRunning ? 200 : 202).json(responseBody);
}

export async function listScansHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const payload = await listOwnedRepositoryScans(userId, id);

  const responseBody: ApiSuccessResponse<{
    repositoryId: string;
    scans: RepositoryScanSummary[];
  }> = {
    status: "success",
    data: payload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getScanDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, scanId } = repoScanParamsSchema.parse(req.params);
  const scan = await getOwnedRepositoryScanDetail(userId, id, scanId);

  const responseBody: ApiSuccessResponse<{ scan: RepositoryScanSummary }> = {
    status: "success",
    data: { scan },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listFindingsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const query = findingsQuerySchema.parse(req.query);
  const page = await listOwnedRepositoryFindings(userId, id, query);

  const responseBody: ApiSuccessResponse<PaginatedScanFindings> = {
    status: "success",
    data: page,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getFindingDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, findingId } = repoFindingParamsSchema.parse(req.params);
  const finding = await getOwnedFindingDetail(userId, id, findingId);

  const responseBody: ApiSuccessResponse<{ finding: ScanFindingItem }> = {
    status: "success",
    data: { finding },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function updateFindingStatusHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, findingId } = repoFindingParamsSchema.parse(req.params);
  const body = updateFindingStatusBodySchema.parse(req.body);
  const finding = await updateOwnedFindingStatus(userId, id, findingId, body.status);

  const responseBody: ApiSuccessResponse<{ finding: ScanFindingItem }> = {
    status: "success",
    data: { finding },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getSecuritySummaryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const summary = await getOwnedSecuritySummary(userId, id);

  const responseBody: ApiSuccessResponse<SecuritySummaryPayload> = {
    status: "success",
    data: summary,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getQualitySummaryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const summary = await getOwnedQualitySummary(userId, id);

  const responseBody: ApiSuccessResponse<QualitySummaryPayload> = {
    status: "success",
    data: summary,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
