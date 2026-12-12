import path from "node:path";
import type { IngestionStatus, RepositorySourceType } from "@reposentinel/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { enqueueCodeIntelligenceJob } from "../../queues/code-intelligence.queue.js";
import { logger } from "../../utils/logger.js";
import { discoverRepositoryFiles } from "./file-discovery.service.js";
import {
  downloadPublicGitHubArchive,
  fetchPublicGitHubMetadata,
  parseGitHubRepositoryUrl,
  type FetchLike,
} from "./github-importer.service.js";
import {
  getTempUploadsRoot,
  prepareCleanRepositoryDir,
  removeRepositoryStorageDir,
  removeTempFileSafely,
} from "./storage.service.js";
import { extractZipSafely } from "./zip-extractor.service.js";

export interface RepositoryIngestionJobPayload {
  repositoryId: string;
  jobId: string;
  sourceType: RepositorySourceType;
  tempArchivePath?: string;
  githubUrl?: string;
}

export interface IngestionProcessorDependencies {
  fetchImpl?: FetchLike;
  autoTriggerCodeIntelligence?: boolean;
}

const FILE_INSERT_BATCH_SIZE = 500;

async function updateIngestionStage(
  repositoryId: string,
  jobId: string,
  status: IngestionStatus,
  extra?: { startedAt?: Date },
): Promise<void> {
  await prisma.$transaction([
    prisma.repository.update({
      where: { id: repositoryId },
      data: {
        status,
        errorMessage: null,
        ...(extra?.startedAt ? { ingestionStartedAt: extra.startedAt } : {}),
      },
    }),
    prisma.repositoryIngestionJob.update({
      where: { id: jobId },
      data: {
        status,
        errorMessage: null,
        ...(extra?.startedAt ? { startedAt: extra.startedAt } : {}),
      },
    }),
  ]);
}

function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.slice(0, 500);
}

export async function processRepositoryIngestionJob(
  payload: RepositoryIngestionJobPayload,
  deps: IngestionProcessorDependencies = {},
): Promise<void> {
  const { repositoryId, jobId, sourceType } = payload;
  let workingTempArchivePath = payload.tempArchivePath;
  let shouldCleanupTempArchive = Boolean(payload.tempArchivePath);

  const existingRepository = await prisma.repository.findUnique({
    where: { id: repositoryId },
    select: { id: true, name: true, description: true },
  });

  if (!existingRepository) {
    await removeTempFileSafely(workingTempArchivePath).catch(() => undefined);
    logger.warn("Skipping ingestion job for deleted repository", { repositoryId, jobId });
    return;
  }

  await prisma.repositoryIngestionJob.update({
    where: { id: jobId },
    data: {
      attempts: { increment: 1 },
    },
  });

  try {
    const startedAt = new Date();
    let resolvedBranch: string | undefined;
    let commitSha: string | null | undefined;
    let resolvedDescription: string | null | undefined;

    if (sourceType === "GITHUB") {
      if (!payload.githubUrl) {
        throw new Error("Missing GitHub URL for GitHub ingestion job");
      }

      await updateIngestionStage(repositoryId, jobId, "DOWNLOADING", { startedAt });

      const parsedUrl = parseGitHubRepositoryUrl(payload.githubUrl);
      const githubMetadata = await fetchPublicGitHubMetadata(parsedUrl, {
        fetchImpl: deps.fetchImpl,
      });

      resolvedBranch = githubMetadata.resolvedBranch;
      commitSha = githubMetadata.commitSha;
      resolvedDescription = existingRepository.description ?? githubMetadata.description;

      workingTempArchivePath = path.join(getTempUploadsRoot(), `${repositoryId}-${jobId}.zip`);
      shouldCleanupTempArchive = true;

      await downloadPublicGitHubArchive(githubMetadata, workingTempArchivePath, {
        fetchImpl: deps.fetchImpl,
      });
    } else {
      if (!workingTempArchivePath) {
        throw new Error("Missing uploaded ZIP archive path for ZIP ingestion job");
      }
      await updateIngestionStage(repositoryId, jobId, "EXTRACTING", { startedAt });
    }

    if (sourceType === "GITHUB") {
      await updateIngestionStage(repositoryId, jobId, "EXTRACTING");
    }

    const storageDir = await prepareCleanRepositoryDir(repositoryId);

    await extractZipSafely(workingTempArchivePath, storageDir, {
      stripTopLevelDir: sourceType === "GITHUB",
    });

    await updateIngestionStage(repositoryId, jobId, "INDEXING_FILES");

    const discovery = await discoverRepositoryFiles(storageDir);
    const completedAt = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.repositoryFile.deleteMany({
        where: { repositoryId },
      });

      for (let i = 0; i < discovery.files.length; i += FILE_INSERT_BATCH_SIZE) {
        const batch = discovery.files.slice(i, i + FILE_INSERT_BATCH_SIZE);
        await tx.repositoryFile.createMany({
          data: batch.map((file) => ({
            repositoryId,
            relativePath: file.relativePath,
            name: file.name,
            extension: file.extension,
            language: file.language,
            sizeBytes: file.sizeBytes,
            sha256Hash: file.sha256Hash,
            lineCount: file.lineCount,
            isGenerated: file.isGenerated,
            isAnalyzable: file.isAnalyzable,
          })),
        });
      }

      await tx.repository.update({
        where: { id: repositoryId },
        data: {
          storagePath: storageDir,
          status: "COMPLETED",
          errorMessage: null,
          totalFiles: discovery.totalFiles,
          eligibleFiles: discovery.eligibleFiles,
          directoryCount: discovery.directoryCount,
          repositorySizeBytes: discovery.repositorySizeBytes,
          totalSourceSizeBytes: discovery.totalSourceSizeBytes,
          languageStats: discovery.languageStats as unknown as Prisma.InputJsonValue,
          ingestionCompletedAt: completedAt,
          ...(resolvedBranch ? { defaultBranch: resolvedBranch } : {}),
          ...(commitSha !== undefined ? { commitSha } : {}),
          ...(resolvedDescription !== undefined ? { description: resolvedDescription } : {}),
        },
      });

      await tx.repositoryIngestionJob.update({
        where: { id: jobId },
        data: {
          status: "COMPLETED",
          errorMessage: null,
          completedAt,
          metadata: {
            totalFiles: discovery.totalFiles,
            eligibleFiles: discovery.eligibleFiles,
            directoryCount: discovery.directoryCount,
          },
        },
      });
    });

    logger.info("Repository ingestion completed", {
      repositoryId,
      jobId,
      sourceType,
      totalFiles: discovery.totalFiles,
      eligibleFiles: discovery.eligibleFiles,
    });

    if (deps.autoTriggerCodeIntelligence !== false) {
      try {
        const run = await prisma.codeIntelligenceRun.create({
          data: {
            repositoryId,
            status: "PENDING",
          },
          select: { id: true },
        });
        await prisma.repository.update({
          where: { id: repositoryId },
          data: { codeIntelligenceStatus: "PENDING" },
        });
        const bullJobId = await enqueueCodeIntelligenceJob({
          repositoryId,
          runId: run.id,
        });
        await prisma.codeIntelligenceRun.update({
          where: { id: run.id },
          data: { bullJobId },
        });
      } catch (ciError) {
        logger.warn("Failed to enqueue automatic code intelligence job after ingestion", {
          repositoryId,
          error: ciError instanceof Error ? ciError.message : String(ciError),
        });
      }
    }
  } catch (error) {
    const safeMessage = sanitizeErrorMessage(error);
    const failedAt = new Date();

    await removeRepositoryStorageDir(repositoryId).catch(() => undefined);

    await prisma.$transaction([
      prisma.repository.updateMany({
        where: { id: repositoryId },
        data: {
          status: "FAILED",
          errorMessage: safeMessage,
          storagePath: null,
          ingestionCompletedAt: failedAt,
        },
      }),
      prisma.repositoryIngestionJob.updateMany({
        where: { id: jobId },
        data: {
          status: "FAILED",
          errorMessage: safeMessage,
          completedAt: failedAt,
        },
      }),
    ]);

    logger.error("Repository ingestion failed", {
      repositoryId,
      jobId,
      sourceType,
      error: safeMessage,
    });

    throw error;
  } finally {
    if (shouldCleanupTempArchive && workingTempArchivePath) {
      await removeTempFileSafely(workingTempArchivePath).catch((cleanupError) => {
        logger.warn("Failed to remove temporary upload archive", {
          repositoryId,
          error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        });
      });
    }
  }
}
