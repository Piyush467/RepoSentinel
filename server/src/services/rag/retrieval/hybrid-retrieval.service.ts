import fs from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import type {
  RagSearchResultItem,
  RepositorySearchPayload,
  RetrievalMethod,
} from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import { prisma } from "../../../config/prisma.js";
import {
  assertStrictChildWithinBase,
  resolveRepositoryStorageDir,
} from "../../repository-ingestion/storage.service.js";
import { sanitizeSourceTextForRag } from "../chunking/sensitive-filter.service.js";
import { getSharedEmbeddingProvider } from "../embeddings/local-embedding.service.js";
import type { EmbeddingProvider, VectorSearchHit, VectorStorePort } from "../types.js";
import { getSharedVectorStore } from "../vector-store/qdrant-vector-store.service.js";

const RRF_K = 60;

export function extractQueryTerms(query: string): string[] {
  const rawTokens = query
    .split(/[^A-Za-z0-9_.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const expanded = new Set<string>();
  for (const token of rawTokens) {
    expanded.add(token.toLowerCase());
    // Expand camelCase and snake_case segments for exact symbol identifier matching
    const subParts = token
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[_\s./-]+/)
      .filter((p) => p.length >= 2);
    for (const part of subParts) {
      expanded.add(part.toLowerCase());
    }
  }

  return [...expanded].slice(0, 12);
}

async function readSanitizedLineSliceFromDisk(params: {
  repositoryRootDir: string;
  relativePath: string;
  startLine: number;
  endLine: number;
}): Promise<string | null> {
  const fullPath = path.join(params.repositoryRootDir, params.relativePath);
  assertStrictChildWithinBase(params.repositoryRootDir, fullPath);

  try {
    const stats = await fs.lstat(fullPath);
    if (
      stats.isSymbolicLink() ||
      !stats.isFile() ||
      stats.size > env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024
    ) {
      return null;
    }
    const raw = await fs.readFile(fullPath, "utf8");
    const sanitized = sanitizeSourceTextForRag({
      relativePath: params.relativePath,
      content: raw,
    });
    if (sanitized.excluded) {
      return null;
    }
    const lines = sanitized.sanitizedContent.split(/\r\n|\r|\n/);
    const startIdx = Math.max(0, params.startLine - 1);
    const endIdx = Math.min(lines.length, params.endLine);
    return lines.slice(startIdx, endIdx).join("\n");
  } catch {
    return null;
  }
}

export function fuseHybridResultsRrf(params: {
  semanticCandidates: Array<{
    chunkId: string;
    hit: VectorSearchHit;
    chunk: {
      id: string;
      fileId: string;
      relativePath: string;
      startLine: number;
      endLine: number;
      symbolName: string | null;
      qualifiedName: string | null;
      symbolKind: RagSearchResultItem["symbolKind"];
      language: string;
      chunkType: RagSearchResultItem["chunkType"];
      contentHash: string;
    };
  }>;
  lexicalCandidates: Array<{
    chunk: {
      id: string;
      fileId: string;
      relativePath: string;
      startLine: number;
      endLine: number;
      symbolName: string | null;
      qualifiedName: string | null;
      symbolKind: RagSearchResultItem["symbolKind"];
      language: string;
      chunkType: RagSearchResultItem["chunkType"];
      contentHash: string;
    };
    lexicalScore: number;
    snippet: string;
  }>;
  topK: number;
  minScore: number;
}): RagSearchResultItem[] {
  const merged = new Map<
    string,
    {
      item: RagSearchResultItem;
      rrfScore: number;
      hasSemantic: boolean;
      hasLexical: boolean;
    }
  >();

  // Rank semantic candidates
  params.semanticCandidates.forEach((cand, idx) => {
    const rank = idx + 1;
    const semRrf = 1 / (RRF_K + rank);

    merged.set(cand.chunk.id, {
      item: {
        chunkId: cand.chunk.id,
        fileId: cand.chunk.fileId,
        relativePath: cand.chunk.relativePath,
        startLine: cand.chunk.startLine,
        endLine: cand.chunk.endLine,
        symbolName: cand.chunk.symbolName,
        qualifiedName: cand.chunk.qualifiedName,
        symbolKind: cand.chunk.symbolKind,
        language: cand.chunk.language,
        chunkType: cand.chunk.chunkType,
        snippet: cand.hit.payload.chunkText,
        retrievalMethod: "SEMANTIC",
        semanticScore: Math.round(cand.hit.score * 10_000) / 10_000,
        lexicalScore: null,
        combinedScore: semRrf,
        contentHash: cand.chunk.contentHash,
      },
      rrfScore: semRrf,
      hasSemantic: true,
      hasLexical: false,
    });
  });

  // Rank lexical candidates and fuse scores cleanly
  params.lexicalCandidates.forEach((cand, idx) => {
    const rank = idx + 1;
    const lexRrf = 1 / (RRF_K + rank);
    const existing = merged.get(cand.chunk.id);

    if (existing) {
      existing.hasLexical = true;
      existing.rrfScore += lexRrf;
      existing.item.lexicalScore = Math.round(cand.lexicalScore * 10_000) / 10_000;
      existing.item.combinedScore = existing.rrfScore;
      existing.item.retrievalMethod = "HYBRID";
    } else {
      merged.set(cand.chunk.id, {
        item: {
          chunkId: cand.chunk.id,
          fileId: cand.chunk.fileId,
          relativePath: cand.chunk.relativePath,
          startLine: cand.chunk.startLine,
          endLine: cand.chunk.endLine,
          symbolName: cand.chunk.symbolName,
          qualifiedName: cand.chunk.qualifiedName,
          symbolKind: cand.chunk.symbolKind,
          language: cand.chunk.language,
          chunkType: cand.chunk.chunkType,
          snippet: cand.snippet,
          retrievalMethod: "LEXICAL",
          semanticScore: null,
          lexicalScore: Math.round(cand.lexicalScore * 10_000) / 10_000,
          combinedScore: lexRrf,
          contentHash: cand.chunk.contentHash,
        },
        rrfScore: lexRrf,
        hasSemantic: false,
        hasLexical: true,
      });
    }
  });

  // Normalize RRF score to a clear 0..1 scale relative to max theoretical dual-rank 1 score: 2 / (RRF_K + 1)
  const maxTheoreticalRrf = 2 / (RRF_K + 1);

  return [...merged.values()]
    .map((entry) => {
      const normalizedScore = Math.min(1, entry.rrfScore / maxTheoreticalRrf);
      const method: RetrievalMethod =
        entry.hasSemantic && entry.hasLexical
          ? "HYBRID"
          : entry.hasSemantic
            ? "SEMANTIC"
            : "LEXICAL";
      return {
        ...entry.item,
        retrievalMethod: method,
        combinedScore: Math.round(normalizedScore * 10_000) / 10_000,
      };
    })
    .filter((item) => {
      // Enforce configurable minimum relevance cutoff cleanly across semantic & lexical hits
      if (
        item.semanticScore !== null &&
        item.semanticScore < params.minScore &&
        item.lexicalScore === null
      ) {
        return false;
      }
      if (item.semanticScore === null && (item.lexicalScore ?? 0) <= 0) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.combinedScore - a.combinedScore)
    .slice(0, params.topK);
}

export async function searchRepositoryHybrid(
  params: {
    repositoryId: string;
    query: string;
    topK?: number;
    language?: string;
    minScore?: number;
  },
  deps: {
    embeddingProvider?: EmbeddingProvider;
    vectorStore?: VectorStorePort;
  } = {},
): Promise<RepositorySearchPayload> {
  const topK = params.topK ?? 10;
  const minScore = params.minScore ?? env.RAG_MIN_RELEVANCE_SCORE;
  const embeddingProvider = deps.embeddingProvider ?? getSharedEmbeddingProvider();
  const vectorStore = deps.vectorStore ?? getSharedVectorStore();

  // 1. Semantic Search via local embeddings + Qdrant repository-scoped filter
  let semanticAvailable = true;
  let semanticError: string | null = null;
  let vectorHits: VectorSearchHit[] = [];

  try {
    const queryVector = await embeddingProvider.embedQuery(params.query);
    vectorHits = await vectorStore.searchRepository({
      collectionName: env.QDRANT_COLLECTION_NAME,
      repositoryId: params.repositoryId,
      queryVector,
      limit: Math.min(40, topK * 3),
      scoreThreshold: minScore,
      language: params.language,
    });
  } catch (error) {
    semanticAvailable = false;
    semanticError = error instanceof Error ? error.message : String(error);
  }

  // Verify semantic hits against active PostgreSQL CodeChunk records so stale/deleted vectors are never returned
  const semanticPointIds = vectorHits.map((h) => h.qdrantPointId);
  const verifiedSemanticChunks =
    semanticPointIds.length > 0
      ? await prisma.codeChunk.findMany({
          where: {
            repositoryId: params.repositoryId,
            indexingStatus: "INDEXED",
            qdrantPointId: { in: semanticPointIds },
          },
          select: {
            id: true,
            fileId: true,
            qdrantPointId: true,
            relativePath: true,
            startLine: true,
            endLine: true,
            symbolName: true,
            qualifiedName: true,
            symbolKind: true,
            language: true,
            chunkType: true,
            contentHash: true,
          },
        })
      : [];

  const chunkByPointId = new Map(verifiedSemanticChunks.map((c) => [c.qdrantPointId, c]));
  const semanticCandidates = vectorHits
    .map((hit) => {
      const chunk = chunkByPointId.get(hit.qdrantPointId);
      if (!chunk || chunk.contentHash !== hit.payload.contentHash) {
        return null;
      }
      return { chunkId: chunk.id, hit, chunk };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  // 2. Lexical Search over PostgreSQL indexed CodeChunk records + verified on-disk lines
  const queryTerms = extractQueryTerms(params.query);
  const lexicalCandidates: Array<{
    chunk: {
      id: string;
      fileId: string;
      relativePath: string;
      startLine: number;
      endLine: number;
      symbolName: string | null;
      qualifiedName: string | null;
      symbolKind: RagSearchResultItem["symbolKind"];
      language: string;
      chunkType: RagSearchResultItem["chunkType"];
      contentHash: string;
    };
    lexicalScore: number;
    snippet: string;
  }> = [];

  if (queryTerms.length > 0) {
    const orConditions: Prisma.CodeChunkWhereInput[] = queryTerms.flatMap((term) => [
      { symbolName: { contains: term, mode: "insensitive" } },
      { qualifiedName: { contains: term, mode: "insensitive" } },
      { relativePath: { contains: term, mode: "insensitive" } },
    ]);

    const candidateChunks = await prisma.codeChunk.findMany({
      where: {
        repositoryId: params.repositoryId,
        indexingStatus: "INDEXED",
        ...(params.language ? { language: params.language } : {}),
        ...(orConditions.length > 0 ? { OR: orConditions } : {}),
      },
      take: 60,
      select: {
        id: true,
        fileId: true,
        relativePath: true,
        startLine: true,
        endLine: true,
        symbolName: true,
        qualifiedName: true,
        symbolKind: true,
        language: true,
        chunkType: true,
        contentHash: true,
      },
    });

    // If symbol/path metadata didn't yield enough candidates, scan a bounded set of indexed chunks on disk
    const chunksToScore =
      candidateChunks.length >= topK
        ? candidateChunks
        : await prisma.codeChunk.findMany({
            where: {
              repositoryId: params.repositoryId,
              indexingStatus: "INDEXED",
              ...(params.language ? { language: params.language } : {}),
            },
            orderBy: [{ relativePath: "asc" }, { startLine: "asc" }],
            take: 80,
            select: {
              id: true,
              fileId: true,
              relativePath: true,
              startLine: true,
              endLine: true,
              symbolName: true,
              qualifiedName: true,
              symbolKind: true,
              language: true,
              chunkType: true,
              contentHash: true,
            },
          });

    const repoRootDir = resolveRepositoryStorageDir(params.repositoryId);

    for (const chunk of chunksToScore) {
      const sliceText = await readSanitizedLineSliceFromDisk({
        repositoryRootDir: repoRootDir,
        relativePath: chunk.relativePath,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
      });
      if (!sliceText) continue;

      const lowerBody = sliceText.toLowerCase();
      const lowerPath = chunk.relativePath.toLowerCase();
      const lowerSym = (chunk.qualifiedName ?? chunk.symbolName ?? "").toLowerCase();

      let matchedWeight = 0;
      for (const term of queryTerms) {
        if (lowerSym === term) matchedWeight += 3.0;
        else if (lowerSym.includes(term)) matchedWeight += 2.0;
        if (lowerPath.includes(term)) matchedWeight += 1.5;
        if (lowerBody.includes(term)) matchedWeight += 1.0;
      }

      if (matchedWeight > 0) {
        const maxPossibleWeight = queryTerms.length * 4.5;
        const lexicalScore = Math.min(1, matchedWeight / maxPossibleWeight);
        const header = `// File: ${chunk.relativePath}:${chunk.startLine}-${chunk.endLine} (${chunk.language})`;
        lexicalCandidates.push({
          chunk,
          lexicalScore,
          snippet: `${header}\n${sliceText}`,
        });
      }
    }

    lexicalCandidates.sort((a, b) => b.lexicalScore - a.lexicalScore);
  }

  const fused = fuseHybridResultsRrf({
    semanticCandidates,
    lexicalCandidates: lexicalCandidates.slice(0, topK * 3),
    topK,
    minScore,
  });

  return {
    repositoryId: params.repositoryId,
    query: params.query,
    topK,
    minScore,
    semanticAvailable,
    semanticError,
    results: fused,
    totalResults: fused.length,
  };
}
