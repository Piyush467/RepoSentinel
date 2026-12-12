import type { Prisma } from "@prisma/client";
import type {
  ChunksQuery,
  CodeChunkItem,
  EmbeddingIndexSummary,
  IndexingRunStatus,
  IndexingRunSummary,
  PaginatedCodeChunks,
  RagIndexingHealthPayload,
  RagSearchRequestInput,
  RepositoryIndexingOverviewPayload,
  RepositorySearchPayload,
} from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import { enqueueRagIndexingJob } from "../../queues/rag-indexing.queue.js";
import {
  getSharedEmbeddingProvider,
  getSharedVectorStore,
  searchRepositoryHybrid,
} from "../../services/rag/index.js";
import { AppError } from "../../utils/app-error.js";

const ACTIVE_INDEXING_STATUSES = new Set<IndexingRunStatus>([
  "PENDING",
  "CHUNKING",
  "EMBEDDING",
  "UPSERTING_VECTORS",
  "CLEANING_STALE",
]);

const RUN_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  bullJobId: true,
  status: true,
  progress: true,
  currentStage: true,
  totalFiles: true,
  processedFiles: true,
  totalChunks: true,
  embeddedChunks: true,
  skippedUnchangedChunks: true,
  removedStaleChunks: true,
  failedChunks: true,
  durationMs: true,
  errorMessage: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedRun = Prisma.IndexingRunGetPayload<{
  select: typeof RUN_PUBLIC_SELECT;
}>;

const INDEX_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  provider: true,
  modelName: true,
  dimensions: true,
  collectionName: true,
  status: true,
  indexedChunkCount: true,
  failedChunkCount: true,
  lastIndexedAt: true,
  lastError: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedIndex = Prisma.EmbeddingIndexGetPayload<{
  select: typeof INDEX_PUBLIC_SELECT;
}>;

const CHUNK_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  fileId: true,
  symbolId: true,
  qdrantPointId: true,
  relativePath: true,
  language: true,
  symbolName: true,
  qualifiedName: true,
  symbolKind: true,
  parentSymbolName: true,
  exported: true,
  chunkType: true,
  startLine: true,
  endLine: true,
  contentHash: true,
  tokenEstimate: true,
  indexingStatus: true,
  errorMessage: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedChunk = Prisma.CodeChunkGetPayload<{
  select: typeof CHUNK_PUBLIC_SELECT;
}>;

function toRunSummary(run: SelectedRun): IndexingRunSummary {
  return {
    id: run.id,
    repositoryId: run.repositoryId,
    bullJobId: run.bullJobId,
    status: run.status,
    progress: run.progress,
    currentStage: run.currentStage,
    totalFiles: run.totalFiles,
    processedFiles: run.processedFiles,
    totalChunks: run.totalChunks,
    embeddedChunks: run.embeddedChunks,
    skippedUnchangedChunks: run.skippedUnchangedChunks,
    removedStaleChunks: run.removedStaleChunks,
    failedChunks: run.failedChunks,
    durationMs: run.durationMs,
    errorMessage: run.errorMessage,
    startedAt: run.startedAt ? run.startedAt.toISOString() : null,
    completedAt: run.completedAt ? run.completedAt.toISOString() : null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

function toIndexSummary(index: SelectedIndex): EmbeddingIndexSummary {
  return {
    id: index.id,
    repositoryId: index.repositoryId,
    provider: index.provider,
    modelName: index.modelName,
    dimensions: index.dimensions,
    collectionName: index.collectionName,
    status: index.status,
    indexedChunkCount: index.indexedChunkCount,
    failedChunkCount: index.failedChunkCount,
    lastIndexedAt: index.lastIndexedAt ? index.lastIndexedAt.toISOString() : null,
    lastError: index.lastError,
    createdAt: index.createdAt.toISOString(),
    updatedAt: index.updatedAt.toISOString(),
  };
}

function toChunkItem(chunk: SelectedChunk): CodeChunkItem {
  return {
    id: chunk.id,
    repositoryId: chunk.repositoryId,
    fileId: chunk.fileId,
    symbolId: chunk.symbolId,
    qdrantPointId: chunk.qdrantPointId,
    relativePath: chunk.relativePath,
    language: chunk.language,
    symbolName: chunk.symbolName,
    qualifiedName: chunk.qualifiedName,
    symbolKind: chunk.symbolKind,
    parentSymbolName: chunk.parentSymbolName,
    exported: chunk.exported,
    chunkType: chunk.chunkType,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    contentHash: chunk.contentHash,
    tokenEstimate: chunk.tokenEstimate,
    indexingStatus: chunk.indexingStatus,
    errorMessage: chunk.errorMessage,
    createdAt: chunk.createdAt.toISOString(),
    updatedAt: chunk.updatedAt.toISOString(),
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      status: true,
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

export async function triggerOwnedRepositoryIndexing(
  ownerId: string,
  repositoryId: string,
): Promise<{ run: IndexingRunSummary; alreadyRunning: boolean }> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must complete before building RAG vector index",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  const latestRun = await prisma.indexingRun.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: RUN_PUBLIC_SELECT,
  });

  if (latestRun && ACTIVE_INDEXING_STATUSES.has(latestRun.status)) {
    return {
      run: toRunSummary(latestRun),
      alreadyRunning: true,
    };
  }

  const createdRun = await prisma.$transaction(async (tx) => {
    await tx.repository.update({
      where: { id: repositoryId },
      data: { ragIndexStatus: "PENDING" },
    });

    return tx.indexingRun.create({
      data: {
        repositoryId,
        status: "PENDING",
        progress: 0,
        currentStage: "Queued for AST chunking and Qdrant indexing",
      },
      select: RUN_PUBLIC_SELECT,
    });
  });

  try {
    const bullJobId = await enqueueRagIndexingJob({
      repositoryId,
      runId: createdRun.id,
    });

    const updated = await prisma.indexingRun.update({
      where: { id: createdRun.id },
      data: { bullJobId },
      select: RUN_PUBLIC_SELECT,
    });

    return {
      run: toRunSummary(updated),
      alreadyRunning: false,
    };
  } catch {
    await prisma.$transaction([
      prisma.indexingRun.update({
        where: { id: createdRun.id },
        data: {
          status: "FAILED",
          progress: 100,
          errorMessage: "Failed to enqueue RAG indexing job onto Redis/BullMQ.",
          completedAt: new Date(),
        },
      }),
      prisma.repository.update({
        where: { id: repositoryId },
        data: { ragIndexStatus: "FAILED" },
      }),
    ]);

    throw new AppError({
      message: "RAG indexing queue is currently unavailable. Verify Redis is running.",
      statusCode: 503,
      code: "RAG_QUEUE_UNAVAILABLE",
    });
  }
}

export async function getOwnedRepositoryIndexingOverview(
  ownerId: string,
  repositoryId: string,
): Promise<RepositoryIndexingOverviewPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const [embeddingIndex, recentRuns] = await Promise.all([
    prisma.embeddingIndex.findUnique({
      where: { repositoryId },
      select: INDEX_PUBLIC_SELECT,
    }),
    prisma.indexingRun.findMany({
      where: { repositoryId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: RUN_PUBLIC_SELECT,
    }),
  ]);

  const latestRun = recentRuns[0] ?? null;

  return {
    repositoryId,
    hasIndex: Boolean(embeddingIndex || latestRun),
    embeddingIndex: embeddingIndex ? toIndexSummary(embeddingIndex) : null,
    latestRun: latestRun ? toRunSummary(latestRun) : null,
    recentRuns: recentRuns.map(toRunSummary),
  };
}

export async function searchOwnedRepository(
  ownerId: string,
  repositoryId: string,
  input: RagSearchRequestInput,
): Promise<RepositorySearchPayload> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must complete before searching",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  return searchRepositoryHybrid({
    repositoryId,
    query: input.query,
    topK: input.topK,
    language: input.language,
    minScore: input.minScore,
  });
}

export async function listOwnedRepositoryChunks(
  ownerId: string,
  repositoryId: string,
  query: ChunksQuery,
): Promise<PaginatedCodeChunks> {
  await assertOwnedRepository(ownerId, repositoryId);

  const where: Prisma.CodeChunkWhereInput = {
    repositoryId,
    ...(query.language ? { language: query.language } : {}),
    ...(query.chunkType ? { chunkType: query.chunkType } : {}),
    ...(query.indexingStatus ? { indexingStatus: query.indexingStatus } : {}),
    ...(query.search
      ? {
          OR: [
            { symbolName: { contains: query.search, mode: "insensitive" } },
            { qualifiedName: { contains: query.search, mode: "insensitive" } },
            { relativePath: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [total, rows] = await prisma.$transaction([
    prisma.codeChunk.count({ where }),
    prisma.codeChunk.findMany({
      where,
      orderBy: [{ relativePath: "asc" }, { startLine: "asc" }],
      skip,
      take: query.limit,
      select: CHUNK_PUBLIC_SELECT,
    }),
  ]);

  const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

  return {
    items: rows.map(toChunkItem),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems: total,
      totalPages,
    },
  };
}

export async function getOwnedRagHealth(
  ownerId: string,
  repositoryId: string,
): Promise<RagIndexingHealthPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const embeddingProvider = getSharedEmbeddingProvider();
  const vectorStore = getSharedVectorStore();
  const embStatus = embeddingProvider.getStatus();
  const qdrantHealth = await vectorStore.checkHealth(
    env.QDRANT_COLLECTION_NAME,
    embStatus.dimensions,
  );

  return {
    repositoryId,
    embeddingProvider: embStatus.provider,
    embeddingModel: embStatus.modelName,
    embeddingDimensions: embStatus.dimensions,
    collectionName: env.QDRANT_COLLECTION_NAME,
    embeddingModelReady: embStatus.initialized,
    embeddingModelError: embStatus.lastError,
    qdrantReachable: qdrantHealth.reachable,
    qdrantCollectionExists: qdrantHealth.collectionExists,
    qdrantVectorDimensions: qdrantHealth.vectorDimensions,
    qdrantPointCount: qdrantHealth.pointCount,
    qdrantError: qdrantHealth.error,
  };
}
