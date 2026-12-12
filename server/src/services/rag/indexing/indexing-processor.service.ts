import fs from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import type { IndexingRunStatus } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import { prisma } from "../../../config/prisma.js";
import { logger } from "../../../utils/logger.js";
import {
  assertStrictChildWithinBase,
  resolveRepositoryStorageDir,
} from "../../repository-ingestion/storage.service.js";
import {
  generateAstAwareChunks,
  type ChunkingSymbolInput,
} from "../chunking/ast-chunker.service.js";
import {
  sanitizeSourceTextForRag,
  type ExistingSecretHint,
} from "../chunking/sensitive-filter.service.js";
import { getSharedEmbeddingProvider } from "../embeddings/local-embedding.service.js";
import type {
  EmbeddingProvider,
  GeneratedCodeChunkDraft,
  QdrantChunkPayload,
  VectorStorePort,
} from "../types.js";
import { getSharedVectorStore } from "../vector-store/qdrant-vector-store.service.js";

export interface RagIndexingJobPayload {
  repositoryId: string;
  runId: string;
}

export interface RagIndexingProcessorDeps {
  embeddingProvider?: EmbeddingProvider;
  vectorStore?: VectorStorePort;
  batchSize?: number;
}

async function updateIndexingRunStage(params: {
  repositoryId: string;
  runId: string;
  status: IndexingRunStatus;
  progress: number;
  currentStage: string;
  startedAt?: Date;
}): Promise<void> {
  await prisma.$transaction([
    prisma.repository.updateMany({
      where: { id: params.repositoryId },
      data: { ragIndexStatus: params.status },
    }),
    prisma.indexingRun.update({
      where: { id: params.runId },
      data: {
        status: params.status,
        progress: params.progress,
        currentStage: params.currentStage,
        ...(params.startedAt ? { startedAt: params.startedAt } : {}),
      },
    }),
  ]);
}

export async function processRagIndexingJob(
  payload: RagIndexingJobPayload,
  deps: RagIndexingProcessorDeps = {},
): Promise<void> {
  const { repositoryId, runId } = payload;
  const startedAt = new Date();
  const startTimeMs = Date.now();

  const repository = await prisma.repository.findUnique({
    where: { id: repositoryId },
    select: { id: true, status: true },
  });

  if (!repository || repository.status !== "COMPLETED") {
    logger.warn("Skipping RAG indexing job for missing or unready repository", {
      repositoryId,
      runId,
    });
    return;
  }

  const embeddingProvider = deps.embeddingProvider ?? getSharedEmbeddingProvider();
  const vectorStore = deps.vectorStore ?? getSharedVectorStore();
  const batchSize = deps.batchSize ?? env.EMBEDDING_BATCH_SIZE;
  const collectionName = env.QDRANT_COLLECTION_NAME;
  const providerStatus = embeddingProvider.getStatus();

  try {
    await updateIndexingRunStage({
      repositoryId,
      runId,
      status: "CHUNKING",
      progress: 15,
      currentStage: "Generating AST-aware source chunks",
      startedAt,
    });

    const repoRootDir = resolveRepositoryStorageDir(repositoryId);

    const [repoFiles, repoSymbols, existingSecretFindings, existingChunks] = await Promise.all([
      prisma.repositoryFile.findMany({
        where: { repositoryId, isAnalyzable: true, isGenerated: false },
        orderBy: { relativePath: "asc" },
        select: {
          id: true,
          relativePath: true,
          language: true,
          isGenerated: true,
          isAnalyzable: true,
          sizeBytes: true,
        },
      }),
      prisma.codeSymbol.findMany({
        where: { repositoryId },
        select: {
          id: true,
          fileId: true,
          name: true,
          qualifiedName: true,
          kind: true,
          parentSymbolName: true,
          exported: true,
          startLine: true,
          endLine: true,
        },
      }),
      prisma.scanFinding.findMany({
        where: { repositoryId, category: "SECRET" },
        select: {
          relativePath: true,
          ruleId: true,
          startLine: true,
          confidence: true,
        },
      }),
      prisma.codeChunk.findMany({
        where: { repositoryId },
        select: {
          id: true,
          qdrantPointId: true,
          contentHash: true,
          indexingStatus: true,
        },
      }),
    ]);

    const symbolsByFileId = new Map<string, ChunkingSymbolInput[]>();
    for (const sym of repoSymbols) {
      const list = symbolsByFileId.get(sym.fileId) ?? [];
      list.push(sym);
      symbolsByFileId.set(sym.fileId, list);
    }

    const secretsByPath = new Map<string, ExistingSecretHint[]>();
    for (const sec of existingSecretFindings) {
      const list = secretsByPath.get(sec.relativePath) ?? [];
      list.push({
        ruleId: sec.ruleId,
        startLine: sec.startLine,
        confidence: sec.confidence,
      });
      secretsByPath.set(sec.relativePath, list);
    }

    const maxFileBytes = env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
    const allChunks: GeneratedCodeChunkDraft[] = [];
    const fileErrors: Array<{ relativePath: string; error: string }> = [];
    let processedFiles = 0;

    for (const file of repoFiles) {
      const fullPath = path.join(repoRootDir, file.relativePath);
      try {
        assertStrictChildWithinBase(repoRootDir, fullPath);
        const stats = await fs.lstat(fullPath);
        if (stats.isSymbolicLink() || !stats.isFile() || stats.size > maxFileBytes) {
          continue;
        }

        const buffer = await fs.readFile(fullPath);
        if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) {
          continue;
        }

        const rawContent = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
        const sanitization = sanitizeSourceTextForRag({
          relativePath: file.relativePath,
          content: rawContent,
          confirmedSecretFindings: secretsByPath.get(file.relativePath),
        });

        if (sanitization.excluded) {
          continue;
        }

        const fileChunks = generateAstAwareChunks({
          repositoryId,
          file,
          sanitizedContent: sanitization.sanitizedContent,
          symbols: symbolsByFileId.get(file.id) ?? [],
        });

        allChunks.push(...fileChunks);
        processedFiles += 1;
      } catch (err) {
        fileErrors.push({
          relativePath: file.relativePath,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        });
      }
    }

    // Incremental diff by qdrantPointId + contentHash
    const existingByPointId = new Map(existingChunks.map((c) => [c.qdrantPointId, c]));
    const activePointIds = new Set(allChunks.map((c) => c.qdrantPointId));

    const unchangedChunks: GeneratedCodeChunkDraft[] = [];
    const chunksToEmbed: GeneratedCodeChunkDraft[] = [];

    for (const chunk of allChunks) {
      const prev = existingByPointId.get(chunk.qdrantPointId);
      if (prev && prev.indexingStatus === "INDEXED" && prev.contentHash === chunk.contentHash) {
        unchangedChunks.push(chunk);
      } else {
        chunksToEmbed.push(chunk);
      }
    }

    const staleChunks = existingChunks.filter((c) => !activePointIds.has(c.qdrantPointId));

    // Stage 2: Embedding & Upserting changed/new chunks
    let embeddedCount = 0;
    let failedChunksCount = 0;

    if (chunksToEmbed.length > 0) {
      await updateIndexingRunStage({
        repositoryId,
        runId,
        status: "EMBEDDING",
        progress: 45,
        currentStage: `Generating local ${providerStatus.dimensions}-dim embeddings for ${chunksToEmbed.length} chunks`,
      });

      await vectorStore.ensureCollection(collectionName, providerStatus.dimensions);

      await updateIndexingRunStage({
        repositoryId,
        runId,
        status: "UPSERTING_VECTORS",
        progress: 70,
        currentStage: "Upserting vector points into Qdrant",
      });

      for (let i = 0; i < chunksToEmbed.length; i += batchSize) {
        const batch = chunksToEmbed.slice(i, i + batchSize);
        const vectors = await embeddingProvider.embedTexts(batch.map((c) => c.chunkText));

        const qdrantPoints: Array<{
          id: string;
          vector: number[];
          payload: QdrantChunkPayload;
        }> = [];

        batch.forEach((chunk, idx) => {
          const vector = vectors[idx];
          if (!vector) {
            failedChunksCount += 1;
            return;
          }
          qdrantPoints.push({
            id: chunk.qdrantPointId,
            vector,
            payload: {
              repositoryId,
              fileId: chunk.fileId,
              symbolId: chunk.symbolId,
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
              chunkText: chunk.chunkText,
            },
          });
        });

        await vectorStore.upsertPoints(collectionName, providerStatus.dimensions, qdrantPoints);

        // Upsert chunk metadata in PostgreSQL immediately after Qdrant batch succeeds
        await prisma.$transaction(
          batch.map((chunk, idx) => {
            const ok = Boolean(vectors[idx]);
            return prisma.codeChunk.upsert({
              where: {
                repositoryId_qdrantPointId: {
                  repositoryId,
                  qdrantPointId: chunk.qdrantPointId,
                },
              },
              create: {
                repositoryId,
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
                indexingStatus: ok ? "INDEXED" : "FAILED",
                errorMessage: ok ? null : "Embedding missing for chunk",
              },
              update: {
                fileId: chunk.fileId,
                symbolId: chunk.symbolId,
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
                indexingStatus: ok ? "INDEXED" : "FAILED",
                errorMessage: ok ? null : "Embedding missing for chunk",
              },
            });
          }),
        );

        embeddedCount += qdrantPoints.length;
      }
    }

    // Stage 3: Remove stale vectors and stale PostgreSQL chunk rows
    let removedStaleCount = 0;
    if (staleChunks.length > 0) {
      await updateIndexingRunStage({
        repositoryId,
        runId,
        status: "CLEANING_STALE",
        progress: 90,
        currentStage: `Cleaning ${staleChunks.length} stale chunks and Qdrant points`,
      });

      const stalePointIds = staleChunks.map((c) => c.qdrantPointId);
      await vectorStore.deletePointsByIds(collectionName, stalePointIds);

      const deleteResult = await prisma.codeChunk.deleteMany({
        where: {
          repositoryId,
          id: { in: staleChunks.map((c) => c.id) },
        },
      });
      removedStaleCount = deleteResult.count;
    }

    const totalIndexedChunks = unchangedChunks.length + embeddedCount;
    const finalStatus: IndexingRunStatus =
      fileErrors.length > 0 || failedChunksCount > 0 ? "PARTIAL" : "COMPLETED";
    const completedAt = new Date();
    const durationMs = Date.now() - startTimeMs;

    await prisma.$transaction([
      prisma.embeddingIndex.upsert({
        where: { repositoryId },
        create: {
          repositoryId,
          provider: providerStatus.provider,
          modelName: providerStatus.modelName,
          dimensions: providerStatus.dimensions,
          collectionName,
          status: finalStatus,
          indexedChunkCount: totalIndexedChunks,
          failedChunkCount: failedChunksCount,
          lastIndexedAt: completedAt,
          lastError:
            fileErrors.length > 0 ? `${fileErrors.length} file(s) failed during chunking` : null,
        },
        update: {
          provider: providerStatus.provider,
          modelName: providerStatus.modelName,
          dimensions: providerStatus.dimensions,
          collectionName,
          status: finalStatus,
          indexedChunkCount: totalIndexedChunks,
          failedChunkCount: failedChunksCount,
          lastIndexedAt: completedAt,
          lastError:
            fileErrors.length > 0 ? `${fileErrors.length} file(s) failed during chunking` : null,
        },
      }),
      prisma.repository.updateMany({
        where: { id: repositoryId },
        data: { ragIndexStatus: finalStatus },
      }),
      prisma.indexingRun.update({
        where: { id: runId },
        data: {
          status: finalStatus,
          progress: 100,
          currentStage:
            finalStatus === "COMPLETED"
              ? "RAG vector indexing completed"
              : "RAG indexing completed with partial file warnings",
          totalFiles: repoFiles.length,
          processedFiles,
          totalChunks: allChunks.length,
          embeddedChunks: embeddedCount,
          skippedUnchangedChunks: unchangedChunks.length,
          removedStaleChunks: removedStaleCount,
          failedChunks: failedChunksCount,
          durationMs,
          errorDetails:
            fileErrors.length > 0
              ? (fileErrors.slice(0, 100) as unknown as Prisma.InputJsonValue)
              : undefined,
          completedAt,
        },
      }),
    ]);

    logger.info("RAG indexing completed", {
      repositoryId,
      runId,
      status: finalStatus,
      totalChunks: allChunks.length,
      embeddedChunks: embeddedCount,
      skippedUnchangedChunks: unchangedChunks.length,
      removedStaleChunks: removedStaleCount,
      durationMs,
    });
  } catch (error) {
    const safeMessage = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    const completedAt = new Date();
    const durationMs = Date.now() - startTimeMs;

    await prisma.$transaction([
      prisma.embeddingIndex.upsert({
        where: { repositoryId },
        create: {
          repositoryId,
          provider: providerStatus.provider,
          modelName: providerStatus.modelName,
          dimensions: providerStatus.dimensions,
          collectionName,
          status: "FAILED",
          lastError: safeMessage,
        },
        update: {
          status: "FAILED",
          lastError: safeMessage,
        },
      }),
      prisma.repository.updateMany({
        where: { id: repositoryId },
        data: { ragIndexStatus: "FAILED" },
      }),
      prisma.indexingRun.updateMany({
        where: { id: runId },
        data: {
          status: "FAILED",
          progress: 100,
          currentStage: "RAG indexing failed",
          durationMs,
          errorMessage: safeMessage,
          completedAt,
        },
      }),
    ]);

    logger.error("RAG indexing failed", {
      repositoryId,
      runId,
      error: safeMessage,
    });

    throw error;
  }
}
