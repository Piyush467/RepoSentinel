import type {
  ApiSuccessResponse,
  DeleteRepositoryPayload,
  PaginatedRepositoryFiles,
  RepositoryDetail,
  RepositoryStatusPayload,
  RepositorySummary,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  createGithubRepositoryIngestion,
  createZipRepositoryIngestion,
  deleteOwnedRepository,
  getOwnedRepositoryDetail,
  getOwnedRepositoryStatus,
  listOwnedRepositories,
  listOwnedRepositoryFiles,
  retryOwnedRepositoryIngestion,
} from "./repositories.service.js";
import {
  repositoryFilesQuerySchema,
  repositoryIdParamsSchema,
  zipUploadMetadataSchema,
  type GithubImportInput,
} from "./repositories.validation.js";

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

export async function uploadRepositoryZipHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);

  if (!req.file) {
    throw new AppError({
      message: "A .zip repository archive file is required in the 'archive' field",
      statusCode: 400,
      code: "MISSING_ARCHIVE_FILE",
    });
  }

  const parsedMetadata = zipUploadMetadataSchema.parse(req.body ?? {});
  const repository = await createZipRepositoryIngestion(userId, req.file, parsedMetadata);

  const responseBody: ApiSuccessResponse<{ repository: RepositoryDetail }> = {
    status: "success",
    data: { repository },
    timestamp: new Date().toISOString(),
  };

  res.status(202).json(responseBody);
}

export async function importGithubRepositoryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const input = req.body as GithubImportInput;

  const repository = await createGithubRepositoryIngestion(userId, input);

  const responseBody: ApiSuccessResponse<{ repository: RepositoryDetail }> = {
    status: "success",
    data: { repository },
    timestamp: new Date().toISOString(),
  };

  res.status(202).json(responseBody);
}

export async function listRepositoriesHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const repositories = await listOwnedRepositories(userId);

  const responseBody: ApiSuccessResponse<{ repositories: RepositorySummary[] }> = {
    status: "success",
    data: { repositories },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getRepositoryDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repositoryIdParamsSchema.parse(req.params);

  const repository = await getOwnedRepositoryDetail(userId, id);

  const responseBody: ApiSuccessResponse<{ repository: RepositoryDetail }> = {
    status: "success",
    data: { repository },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getRepositoryStatusHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repositoryIdParamsSchema.parse(req.params);

  const statusPayload = await getOwnedRepositoryStatus(userId, id);

  const responseBody: ApiSuccessResponse<RepositoryStatusPayload> = {
    status: "success",
    data: statusPayload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function listRepositoryFilesHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repositoryIdParamsSchema.parse(req.params);
  const query = repositoryFilesQuerySchema.parse(req.query);

  const filesPage = await listOwnedRepositoryFiles(userId, id, query);

  const responseBody: ApiSuccessResponse<PaginatedRepositoryFiles> = {
    status: "success",
    data: filesPage,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function retryRepositoryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repositoryIdParamsSchema.parse(req.params);

  const repository = await retryOwnedRepositoryIngestion(userId, id);

  const responseBody: ApiSuccessResponse<{ repository: RepositoryDetail }> = {
    status: "success",
    data: { repository },
    timestamp: new Date().toISOString(),
  };

  res.status(202).json(responseBody);
}

export async function deleteRepositoryHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repositoryIdParamsSchema.parse(req.params);

  const payload = await deleteOwnedRepository(userId, id);

  const responseBody: ApiSuccessResponse<DeleteRepositoryPayload> = {
    status: "success",
    data: payload,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
