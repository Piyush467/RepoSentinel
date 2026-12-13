import path from "node:path";
import type { Prisma } from "@prisma/client";
import type {
  DeleteRepositoryPayload,
  GithubImportInput,
  LanguageDistribution,
  PaginatedRepositoryFiles,
  RepositoryDetail,
  RepositoryFileItem,
  RepositoryFilesQuery,
  RepositoryIngestionJobSummary,
  RepositoryStatusPayload,
  RepositorySummary,
  ZipUploadMetadataInput,
} from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { removeQueuedCodeIntelligenceJobs } from "../../queues/code-intelligence.queue.js";
import { removeQueuedCodeReviewJobs } from "../../queues/code-review.queue.js";
import { removeQueuedGitHubPrJobs } from "../../queues/github-pr-review.queue.js";
import { removeQueuedRagIndexingJobs } from "../../queues/rag-indexing.queue.js";
import { enqueueRepositoryIngestionJob } from "../../queues/repository-ingestion.queue.js";
import { removeQueuedSecurityScanJobs } from "../../queues/security-analysis.queue.js";
import { getSharedVectorStore } from "../../services/rag/index.js";
import {
  parseGitHubRepositoryUrl,
  removeRepositoryStorageDir,
  removeTempFileSafely,
} from "../../services/repository-ingestion/index.js";
import { AppError } from "../../utils/app-error.js";
import { assertZipMagicBytes } from "./upload.middleware.js";

const REPOSITORY_PUBLIC_SELECT = {
  id: true,
  name: true,
  fullName: true,
  description: true,
  sourceType: true,
  githubUrl: true,
  githubOwner: true,
  githubRepo: true,
  defaultBranch: true,
  commitSha: true,
  status: true,
  errorMessage: true,
  totalFiles: true,
  eligibleFiles: true,
  directoryCount: true,
  repositorySizeBytes: true,
  totalSourceSizeBytes: true,
  languageStats: true,
  ingestionStartedAt: true,
  ingestionCompletedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const INGESTION_JOB_PUBLIC_SELECT = {
  id: true,
  sourceType: true,
  status: true,
  attempts: true,
  errorMessage: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedRepository = Prisma.RepositoryGetPayload<{
  select: typeof REPOSITORY_PUBLIC_SELECT;
}>;

type SelectedJob = Prisma.RepositoryIngestionJobGetPayload<{
  select: typeof INGESTION_JOB_PUBLIC_SELECT;
}>;

function normalizeLanguageStats(raw: Prisma.JsonValue): LanguageDistribution {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const normalized: LanguageDistribution = {};
  for (const [language, value] of Object.entries(raw)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      typeof (value as Record<string, unknown>).fileCount === "number" &&
      typeof (value as Record<string, unknown>).sizeBytes === "number"
    ) {
      normalized[language] = {
        fileCount: (value as Record<string, number>).fileCount!,
        sizeBytes: (value as Record<string, number>).sizeBytes!,
      };
    }
  }
  return normalized;
}

function toRepositorySummary(repo: SelectedRepository): RepositorySummary {
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.fullName,
    description: repo.description,
    sourceType: repo.sourceType,
    githubUrl: repo.githubUrl,
    githubOwner: repo.githubOwner,
    githubRepo: repo.githubRepo,
    defaultBranch: repo.defaultBranch,
    commitSha: repo.commitSha,
    status: repo.status,
    errorMessage: repo.errorMessage,
    totalFiles: repo.totalFiles,
    eligibleFiles: repo.eligibleFiles,
    directoryCount: repo.directoryCount,
    repositorySizeBytes: repo.repositorySizeBytes,
    totalSourceSizeBytes: repo.totalSourceSizeBytes,
    languageStats: normalizeLanguageStats(repo.languageStats),
    ingestionStartedAt: repo.ingestionStartedAt ? repo.ingestionStartedAt.toISOString() : null,
    ingestionCompletedAt: repo.ingestionCompletedAt
      ? repo.ingestionCompletedAt.toISOString()
      : null,
    createdAt: repo.createdAt.toISOString(),
    updatedAt: repo.updatedAt.toISOString(),
  };
}

function toJobSummary(job: SelectedJob): RepositoryIngestionJobSummary {
  return {
    id: job.id,
    sourceType: job.sourceType,
    status: job.status,
    attempts: job.attempts,
    errorMessage: job.errorMessage,
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

function sanitizeDisplayNameFromFilename(originalName: string): string {
  const base = path.basename(originalName, path.extname(originalName)).trim();
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, "-").slice(0, 100);
  return cleaned.length >= 2 ? cleaned : "uploaded-repository";
}

export interface IngestionQueueProducer {
  enqueue: typeof enqueueRepositoryIngestionJob;
}

const defaultQueueProducer: IngestionQueueProducer = {
  enqueue: enqueueRepositoryIngestionJob,
};

export async function createZipRepositoryIngestion(
  ownerId: string,
  uploadedFile: { path: string; originalname: string; size: number },
  metadata: ZipUploadMetadataInput,
  queueProducer: IngestionQueueProducer = defaultQueueProducer,
): Promise<RepositoryDetail> {
  try {
    await assertZipMagicBytes(uploadedFile.path);
  } catch (error) {
    await removeTempFileSafely(uploadedFile.path).catch(() => undefined);
    throw error;
  }

  const customName = metadata.name?.trim();
  const repositoryName =
    customName && customName.length > 0
      ? customName
      : sanitizeDisplayNameFromFilename(uploadedFile.originalname);
  const description = metadata.description?.trim() || null;

  const { repository, job } = await prisma.$transaction(async (tx) => {
    const repo = await tx.repository.create({
      data: {
        name: repositoryName,
        fullName: `zip/${repositoryName}`,
        remoteUrl: null,
        sourceType: "ZIP",
        defaultBranch: "main",
        description,
        status: "PENDING",
        ownerId,
      },
      select: REPOSITORY_PUBLIC_SELECT,
    });

    const createdJob = await tx.repositoryIngestionJob.create({
      data: {
        repositoryId: repo.id,
        sourceType: "ZIP",
        status: "PENDING",
        metadata: {
          uploadedBytes: uploadedFile.size,
        },
      },
      select: INGESTION_JOB_PUBLIC_SELECT,
    });

    return { repository: repo, job: createdJob };
  });

  try {
    const bullJobId = await queueProducer.enqueue({
      repositoryId: repository.id,
      jobId: job.id,
      sourceType: "ZIP",
      tempArchivePath: uploadedFile.path,
    });

    await prisma.repositoryIngestionJob.update({
      where: { id: job.id },
      data: { bullJobId },
    });
  } catch (enqueueError) {
    await removeTempFileSafely(uploadedFile.path).catch(() => undefined);
    const errorMsg =
      enqueueError instanceof Error ? enqueueError.message : "Failed to enqueue ingestion job";
    await prisma.$transaction([
      prisma.repository.update({
        where: { id: repository.id },
        data: { status: "FAILED", errorMessage: errorMsg },
      }),
      prisma.repositoryIngestionJob.update({
        where: { id: job.id },
        data: { status: "FAILED", errorMessage: errorMsg },
      }),
    ]);

    throw new AppError({
      message: "Unable to queue repository ingestion job. Ensure Redis is running.",
      statusCode: 503,
      code: "INGESTION_QUEUE_UNAVAILABLE",
    });
  }

  return {
    ...toRepositorySummary(repository),
    latestJob: toJobSummary(job),
  };
}

export async function createGithubRepositoryIngestion(
  ownerId: string,
  input: GithubImportInput,
  queueProducer: IngestionQueueProducer = defaultQueueProducer,
): Promise<RepositoryDetail> {
  const parsed = parseGitHubRepositoryUrl(input.githubUrl);
  const targetBranch = parsed.requestedBranch ?? "main";

  const duplicate = await prisma.repository.findFirst({
    where: {
      ownerId,
      sourceType: "GITHUB",
      githubOwner: parsed.owner,
      githubRepo: parsed.repo,
      ...(parsed.requestedBranch ? { defaultBranch: parsed.requestedBranch } : {}),
      status: { not: "FAILED" },
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new AppError({
      message: `Repository ${parsed.owner}/${parsed.repo} is already imported or queued`,
      statusCode: 409,
      code: "REPOSITORY_ALREADY_EXISTS",
    });
  }

  const customName = input.name?.trim();
  const repositoryName = customName && customName.length > 0 ? customName : parsed.repo;
  const description = input.description?.trim() || null;

  const { repository, job } = await prisma.$transaction(async (tx) => {
    const repo = await tx.repository.create({
      data: {
        name: repositoryName,
        fullName: `${parsed.owner}/${parsed.repo}`,
        remoteUrl: parsed.canonicalUrl,
        sourceType: "GITHUB",
        githubUrl: input.githubUrl.trim(),
        githubOwner: parsed.owner,
        githubRepo: parsed.repo,
        defaultBranch: targetBranch,
        description,
        status: "PENDING",
        ownerId,
      },
      select: REPOSITORY_PUBLIC_SELECT,
    });

    const createdJob = await tx.repositoryIngestionJob.create({
      data: {
        repositoryId: repo.id,
        sourceType: "GITHUB",
        status: "PENDING",
        metadata: {
          githubUrl: input.githubUrl.trim(),
        },
      },
      select: INGESTION_JOB_PUBLIC_SELECT,
    });

    return { repository: repo, job: createdJob };
  });

  try {
    const bullJobId = await queueProducer.enqueue({
      repositoryId: repository.id,
      jobId: job.id,
      sourceType: "GITHUB",
      githubUrl: input.githubUrl.trim(),
    });

    await prisma.repositoryIngestionJob.update({
      where: { id: job.id },
      data: { bullJobId },
    });
  } catch (enqueueError) {
    const errorMsg =
      enqueueError instanceof Error ? enqueueError.message : "Failed to enqueue ingestion job";
    await prisma.$transaction([
      prisma.repository.update({
        where: { id: repository.id },
        data: { status: "FAILED", errorMessage: errorMsg },
      }),
      prisma.repositoryIngestionJob.update({
        where: { id: job.id },
        data: { status: "FAILED", errorMessage: errorMsg },
      }),
    ]);

    throw new AppError({
      message: "Unable to queue repository ingestion job. Ensure Redis is running.",
      statusCode: 503,
      code: "INGESTION_QUEUE_UNAVAILABLE",
    });
  }

  return {
    ...toRepositorySummary(repository),
    latestJob: toJobSummary(job),
  };
}

export async function listOwnedRepositories(ownerId: string): Promise<RepositorySummary[]> {
  const repositories = await prisma.repository.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    select: REPOSITORY_PUBLIC_SELECT,
  });

  return repositories.map(toRepositorySummary);
}

async function findOwnedRepositoryOrThrow(
  ownerId: string,
  repositoryId: string,
): Promise<SelectedRepository & { ingestionJobs: SelectedJob[] }> {
  const repository = await prisma.repository.findFirst({
    where: {
      id: repositoryId,
      ownerId,
    },
    select: {
      ...REPOSITORY_PUBLIC_SELECT,
      ingestionJobs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: INGESTION_JOB_PUBLIC_SELECT,
      },
    },
  });

  if (!repository) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }

  return repository;
}

export async function getOwnedRepositoryDetail(
  ownerId: string,
  repositoryId: string,
): Promise<RepositoryDetail> {
  const repository = await findOwnedRepositoryOrThrow(ownerId, repositoryId);
  const latestJob = repository.ingestionJobs[0] ? toJobSummary(repository.ingestionJobs[0]) : null;

  return {
    ...toRepositorySummary(repository),
    latestJob,
  };
}

export async function getOwnedRepositoryStatus(
  ownerId: string,
  repositoryId: string,
): Promise<RepositoryStatusPayload> {
  const repository = await findOwnedRepositoryOrThrow(ownerId, repositoryId);
  const latestJob = repository.ingestionJobs[0] ? toJobSummary(repository.ingestionJobs[0]) : null;

  return {
    id: repository.id,
    status: repository.status,
    errorMessage: repository.errorMessage,
    totalFiles: repository.totalFiles,
    eligibleFiles: repository.eligibleFiles,
    directoryCount: repository.directoryCount,
    repositorySizeBytes: repository.repositorySizeBytes,
    totalSourceSizeBytes: repository.totalSourceSizeBytes,
    ingestionStartedAt: repository.ingestionStartedAt
      ? repository.ingestionStartedAt.toISOString()
      : null,
    ingestionCompletedAt: repository.ingestionCompletedAt
      ? repository.ingestionCompletedAt.toISOString()
      : null,
    latestJob,
  };
}

export async function listOwnedRepositoryFiles(
  ownerId: string,
  repositoryId: string,
  query: RepositoryFilesQuery,
): Promise<PaginatedRepositoryFiles> {
  await findOwnedRepositoryOrThrow(ownerId, repositoryId);

  const where: Prisma.RepositoryFileWhereInput = {
    repositoryId,
    ...(query.language ? { language: query.language } : {}),
    ...(query.analyzableOnly !== undefined ? { isAnalyzable: query.analyzableOnly } : {}),
    ...(query.search
      ? {
          relativePath: {
            contains: query.search,
            mode: "insensitive",
          },
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [totalItems, rows] = await prisma.$transaction([
    prisma.repositoryFile.count({ where }),
    prisma.repositoryFile.findMany({
      where,
      orderBy: [{ relativePath: "asc" }],
      skip,
      take: query.limit,
      select: {
        id: true,
        relativePath: true,
        name: true,
        extension: true,
        language: true,
        sizeBytes: true,
        sha256Hash: true,
        lineCount: true,
        isGenerated: true,
        isAnalyzable: true,
        createdAt: true,
      },
    }),
  ]);

  const items: RepositoryFileItem[] = rows.map((file) => ({
    id: file.id,
    relativePath: file.relativePath,
    name: file.name,
    extension: file.extension,
    language: file.language,
    sizeBytes: file.sizeBytes,
    sha256Hash: file.sha256Hash,
    lineCount: file.lineCount,
    isGenerated: file.isGenerated,
    isAnalyzable: file.isAnalyzable,
    createdAt: file.createdAt.toISOString(),
  }));

  return {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems,
      totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit),
    },
  };
}

export async function retryOwnedRepositoryIngestion(
  ownerId: string,
  repositoryId: string,
  queueProducer: IngestionQueueProducer = defaultQueueProducer,
): Promise<RepositoryDetail> {
  const repository = await findOwnedRepositoryOrThrow(ownerId, repositoryId);

  if (repository.status !== "FAILED") {
    throw new AppError({
      message: "Only failed repository ingestions can be retried",
      statusCode: 400,
      code: "REPOSITORY_NOT_FAILED",
    });
  }

  if (repository.sourceType !== "GITHUB" || !repository.githubUrl) {
    throw new AppError({
      message:
        "ZIP upload temporary archives are removed after processing. Please upload the ZIP archive again.",
      statusCode: 400,
      code: "ZIP_RETRY_REQUIRES_REUPLOAD",
    });
  }

  const { updatedRepo, createdJob } = await prisma.$transaction(async (tx) => {
    const repo = await tx.repository.update({
      where: { id: repository.id },
      data: {
        status: "PENDING",
        errorMessage: null,
        ingestionCompletedAt: null,
      },
      select: REPOSITORY_PUBLIC_SELECT,
    });

    const job = await tx.repositoryIngestionJob.create({
      data: {
        repositoryId: repository.id,
        sourceType: "GITHUB",
        status: "PENDING",
        metadata: { retry: true, githubUrl: repository.githubUrl },
      },
      select: INGESTION_JOB_PUBLIC_SELECT,
    });

    return { updatedRepo: repo, createdJob: job };
  });

  const bullJobId = await queueProducer.enqueue({
    repositoryId: updatedRepo.id,
    jobId: createdJob.id,
    sourceType: "GITHUB",
    githubUrl: repository.githubUrl,
  });

  await prisma.repositoryIngestionJob.update({
    where: { id: createdJob.id },
    data: { bullJobId },
  });

  return {
    ...toRepositorySummary(updatedRepo),
    latestJob: toJobSummary(createdJob),
  };
}

export async function deleteOwnedRepository(
  ownerId: string,
  repositoryId: string,
): Promise<DeleteRepositoryPayload> {
  await findOwnedRepositoryOrThrow(ownerId, repositoryId);

  await removeQueuedCodeIntelligenceJobs(repositoryId).catch(() => undefined);
  await removeQueuedSecurityScanJobs(repositoryId).catch(() => undefined);
  await removeQueuedRagIndexingJobs(repositoryId).catch(() => undefined);
  await removeQueuedCodeReviewJobs(repositoryId).catch(() => undefined);
  await removeQueuedGitHubPrJobs(repositoryId).catch(() => undefined);
  await getSharedVectorStore()
    .deleteRepositoryPoints(env.QDRANT_COLLECTION_NAME, repositoryId)
    .catch(() => undefined);

  await prisma.repository.delete({
    where: { id: repositoryId },
  });

  await removeRepositoryStorageDir(repositoryId).catch(() => undefined);

  return {
    deleted: true,
    id: repositoryId,
  };
}
