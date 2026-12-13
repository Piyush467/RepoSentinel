import fs from "node:fs/promises";
import path from "node:path";
import type { RetrievalMethod } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import { prisma } from "../../../config/prisma.js";
import {
  isSensitiveFilePath,
  sanitizeSourceTextForRag,
  searchRepositoryHybrid,
  type EmbeddingProvider,
  type VectorStorePort,
} from "../../rag/index.js";
import {
  assertStrictChildWithinBase,
  resolveRepositoryStorageDir,
} from "../../repository-ingestion/storage.service.js";
import type {
  AssistantDependencyContext,
  AssistantEvidenceItem,
  AssistantRepositoryMetadata,
  AssistantRetrievalPlan,
  AssistantSecurityContext,
} from "../types.js";

async function readVerifiedFileSlice(params: {
  repositoryId: string;
  relativePath: string;
  startLine: number;
  endLine: number;
}): Promise<string | null> {
  if (isSensitiveFilePath(params.relativePath).sensitive) {
    return null;
  }

  const repoRootDir = resolveRepositoryStorageDir(params.repositoryId);
  const fullPath = path.join(repoRootDir, params.relativePath);
  assertStrictChildWithinBase(repoRootDir, fullPath);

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
    const endIdx = Math.min(lines.length, Math.max(params.startLine, params.endLine));
    const slice = lines.slice(startIdx, endIdx).join("\n");
    return slice.trim() ? slice : null;
  } catch {
    return null;
  }
}

export async function executeRepositoryRetrieval(params: {
  repositoryId: string;
  plan: AssistantRetrievalPlan;
  queryKeywords: string[];
  maxEvidenceItems: number;
  deps?: {
    embeddingProvider?: EmbeddingProvider;
    vectorStore?: VectorStorePort;
  };
}): Promise<{
  metadata: AssistantRepositoryMetadata;
  evidence: AssistantEvidenceItem[];
  dependencies: AssistantDependencyContext[];
  securityFindings: AssistantSecurityContext[];
  matchedTargetPaths: string[];
  matchedTargetSymbols: string[];
}> {
  const { repositoryId, plan, queryKeywords, maxEvidenceItems, deps } = params;

  const [repo, embeddingIndex, sampleFileRows] = await Promise.all([
    prisma.repository.findUnique({
      where: { id: repositoryId },
      select: {
        id: true,
        name: true,
        fullName: true,
        defaultBranch: true,
        totalFiles: true,
        eligibleFiles: true,
        ragIndexStatus: true,
        codeIntelligenceStatus: true,
        securityScanStatus: true,
      },
    }),
    prisma.embeddingIndex.findUnique({
      where: { repositoryId },
      select: { indexedChunkCount: true },
    }),
    prisma.repositoryFile.findMany({
      where: { repositoryId, isAnalyzable: true, isGenerated: false },
      orderBy: { relativePath: "asc" },
      take: 40,
      select: {
        id: true,
        relativePath: true,
        language: true,
        lineCount: true,
      },
    }),
  ]);

  if (!repo) {
    throw new Error(`Repository '${repositoryId}' not found during assistant retrieval`);
  }

  const safeSampleFiles = sampleFileRows
    .filter((f) => !isSensitiveFilePath(f.relativePath).sensitive)
    .map((f) => f.relativePath);

  const metadata: AssistantRepositoryMetadata = {
    repositoryId: repo.id,
    name: repo.name,
    fullName: repo.fullName,
    defaultBranch: repo.defaultBranch,
    totalFiles: repo.totalFiles,
    eligibleFiles: repo.eligibleFiles,
    ragIndexStatus: repo.ragIndexStatus,
    indexedChunkCount: embeddingIndex?.indexedChunkCount ?? 0,
    codeIntelligenceStatus: repo.codeIntelligenceStatus,
    securityScanStatus: repo.securityScanStatus,
    sampleFiles: safeSampleFiles,
  };

  type RawCandidate = Omit<AssistantEvidenceItem, "evidenceId">;
  const candidateMap = new Map<string, RawCandidate>();

  const addCandidate = (cand: RawCandidate) => {
    if (isSensitiveFilePath(cand.relativePath).sensitive) return;
    const key = `${cand.relativePath}:${cand.startLine}-${cand.endLine}:${cand.chunkId ?? "direct"}`;
    const existing = candidateMap.get(key);
    if (!existing || cand.score > existing.score) {
      candidateMap.set(key, cand);
    }
  };

  // 1. Run Part 6 hybrid RAG across planned search queries
  for (const query of plan.searchQueries) {
    const ragResult = await searchRepositoryHybrid(
      {
        repositoryId,
        query,
        topK: plan.topKPerQuery,
        minScore: env.RAG_MIN_RELEVANCE_SCORE,
      },
      {
        embeddingProvider: deps?.embeddingProvider,
        vectorStore: deps?.vectorStore,
      },
    );

    for (const hit of ragResult.results) {
      addCandidate({
        chunkId: hit.chunkId,
        fileId: hit.fileId,
        relativePath: hit.relativePath,
        startLine: hit.startLine,
        endLine: hit.endLine,
        symbolName: hit.symbolName,
        qualifiedName: hit.qualifiedName,
        language: hit.language,
        chunkType: hit.chunkType,
        retrievalMethod: hit.retrievalMethod,
        score: hit.combinedScore,
        semanticScore: hit.semanticScore,
        lexicalScore: hit.lexicalScore,
        snippet: hit.snippet,
        contentHash: hit.contentHash,
      });
    }
  }

  // 2. Targeted file path & AST symbol lookups (verified via CodeChunk or sanitized disk read)
  const matchedTargetPaths = new Set<string>();
  const matchedTargetSymbols = new Set<string>();

  if (plan.targetPaths.length > 0) {
    const fileRows = await prisma.repositoryFile.findMany({
      where: {
        repositoryId,
        OR: plan.targetPaths.map((p) => ({
          relativePath: { contains: p, mode: "insensitive" as const },
        })),
      },
      take: 6,
      select: { id: true, relativePath: true, language: true, lineCount: true },
    });

    for (const fileRow of fileRows) {
      if (isSensitiveFilePath(fileRow.relativePath).sensitive) continue;
      matchedTargetPaths.add(fileRow.relativePath);

      const fileChunks = await prisma.codeChunk.findMany({
        where: { repositoryId, fileId: fileRow.id, indexingStatus: "INDEXED" },
        orderBy: { startLine: "asc" },
        take: 4,
        select: {
          id: true,
          fileId: true,
          relativePath: true,
          startLine: true,
          endLine: true,
          symbolName: true,
          qualifiedName: true,
          language: true,
          chunkType: true,
          contentHash: true,
        },
      });

      if (fileChunks.length > 0) {
        for (const chunk of fileChunks) {
          const slice = await readVerifiedFileSlice({
            repositoryId,
            relativePath: chunk.relativePath,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
          });
          if (!slice) continue;
          addCandidate({
            chunkId: chunk.id,
            fileId: chunk.fileId,
            relativePath: chunk.relativePath,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            symbolName: chunk.symbolName,
            qualifiedName: chunk.qualifiedName,
            language: chunk.language,
            chunkType: chunk.chunkType,
            retrievalMethod: "LEXICAL",
            score: 0.92,
            snippet: `// File: ${chunk.relativePath}:${chunk.startLine}-${chunk.endLine} (${chunk.language})\n${slice}`,
            contentHash: chunk.contentHash,
          });
        }
      } else {
        const endLine = Math.min(fileRow.lineCount ?? 80, 80);
        const slice = await readVerifiedFileSlice({
          repositoryId,
          relativePath: fileRow.relativePath,
          startLine: 1,
          endLine,
        });
        if (slice) {
          addCandidate({
            chunkId: null,
            fileId: fileRow.id,
            relativePath: fileRow.relativePath,
            startLine: 1,
            endLine,
            symbolName: null,
            qualifiedName: null,
            language: fileRow.language,
            chunkType: "FILE_SECTION",
            retrievalMethod: "LEXICAL",
            score: 0.88,
            snippet: `// File: ${fileRow.relativePath}:1-${endLine} (${fileRow.language})\n${slice}`,
            contentHash: null,
          });
        }
      }
    }
  }

  const symbolTerms = [
    ...new Set([...plan.targetSymbols, ...queryKeywords.filter((k) => k.length >= 4)]),
  ].slice(0, 6);

  if (plan.includeAstSymbols && symbolTerms.length > 0) {
    const symbolRows = await prisma.codeSymbol.findMany({
      where: {
        repositoryId,
        kind: { not: "IMPORT" },
        OR: symbolTerms.flatMap((term) => [
          { name: { contains: term, mode: "insensitive" as const } },
          { qualifiedName: { contains: term, mode: "insensitive" as const } },
        ]),
      },
      take: 8,
      select: {
        id: true,
        fileId: true,
        relativePath: true,
        name: true,
        qualifiedName: true,
        language: true,
        kind: true,
        startLine: true,
        endLine: true,
      },
    });

    for (const sym of symbolRows) {
      if (isSensitiveFilePath(sym.relativePath).sensitive) continue;
      matchedTargetSymbols.add(sym.name);

      const sliceEnd = Math.min(sym.endLine, sym.startLine + 55);
      const slice = await readVerifiedFileSlice({
        repositoryId,
        relativePath: sym.relativePath,
        startLine: sym.startLine,
        endLine: sliceEnd,
      });
      if (!slice) continue;

      const matchingChunk = await prisma.codeChunk.findFirst({
        where: {
          repositoryId,
          fileId: sym.fileId,
          startLine: { lte: sym.startLine },
          endLine: { gte: sym.startLine },
          indexingStatus: "INDEXED",
        },
        select: { id: true, contentHash: true, chunkType: true },
      });

      const exactMatch = plan.targetSymbols.some((t) => t.toLowerCase() === sym.name.toLowerCase());

      addCandidate({
        chunkId: matchingChunk?.id ?? null,
        fileId: sym.fileId,
        relativePath: sym.relativePath,
        startLine: sym.startLine,
        endLine: sliceEnd,
        symbolName: sym.name,
        qualifiedName: sym.qualifiedName,
        language: sym.language,
        chunkType: matchingChunk?.chunkType ?? sym.kind,
        retrievalMethod: "LEXICAL",
        score: exactMatch ? 0.96 : 0.84,
        snippet: `// File: ${sym.relativePath}:${sym.startLine}-${sliceEnd} (${sym.language})\n// Symbol: ${sym.qualifiedName}\n${slice}`,
        contentHash: matchingChunk?.contentHash ?? null,
      });
    }
  }

  // 3. Dependency graph relationships for multi-file, comparison, and architecture questions
  const dependencies: AssistantDependencyContext[] = [];
  if (plan.includeDependencies) {
    const retrievedFileIds = [
      ...new Set(
        [...candidateMap.values()].map((c) => c.fileId).filter((id): id is string => Boolean(id)),
      ),
    ];

    const depRows = await prisma.codeDependency.findMany({
      where: {
        repositoryId,
        resolutionStatus: "INTERNAL_RESOLVED",
        ...(retrievedFileIds.length > 0
          ? {
              OR: [
                { sourceFileId: { in: retrievedFileIds } },
                { targetFileId: { in: retrievedFileIds } },
              ],
            }
          : {}),
      },
      take: 18,
      select: {
        sourceFileId: true,
        targetFileId: true,
        sourcePath: true,
        targetPath: true,
        rawSpecifier: true,
        dependencyType: true,
        resolutionStatus: true,
        startLine: true,
      },
    });

    const connectedFileIds = new Set<string>();
    for (const dep of depRows) {
      dependencies.push({
        sourcePath: dep.sourcePath,
        targetPath: dep.targetPath,
        rawSpecifier: dep.rawSpecifier,
        dependencyType: dep.dependencyType,
        resolutionStatus: dep.resolutionStatus,
        startLine: dep.startLine,
      });
      if (dep.sourceFileId) connectedFileIds.add(dep.sourceFileId);
      if (dep.targetFileId) connectedFileIds.add(dep.targetFileId);
    }

    // Ensure connected files in dependency edges have at least one evidence snippet
    const missingConnectedIds = [...connectedFileIds]
      .filter((fid) => !retrievedFileIds.includes(fid))
      .slice(0, 4);

    if (missingConnectedIds.length > 0) {
      const connectedChunks = await prisma.codeChunk.findMany({
        where: {
          repositoryId,
          fileId: { in: missingConnectedIds },
          indexingStatus: "INDEXED",
        },
        orderBy: { startLine: "asc" },
        take: 6,
        select: {
          id: true,
          fileId: true,
          relativePath: true,
          startLine: true,
          endLine: true,
          symbolName: true,
          qualifiedName: true,
          language: true,
          chunkType: true,
          contentHash: true,
        },
      });

      for (const chunk of connectedChunks) {
        const slice = await readVerifiedFileSlice({
          repositoryId,
          relativePath: chunk.relativePath,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
        });
        if (!slice) continue;
        addCandidate({
          chunkId: chunk.id,
          fileId: chunk.fileId,
          relativePath: chunk.relativePath,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          symbolName: chunk.symbolName,
          qualifiedName: chunk.qualifiedName,
          language: chunk.language,
          chunkType: chunk.chunkType,
          retrievalMethod: "LEXICAL" as RetrievalMethod,
          score: 0.72,
          snippet: `// File: ${chunk.relativePath}:${chunk.startLine}-${chunk.endLine} (${chunk.language})\n${slice}`,
          contentHash: chunk.contentHash,
        });
      }
    }
  }

  // 4. Masked security findings (never raw secrets)
  const securityFindings: AssistantSecurityContext[] = [];
  if (plan.includeSecurityFindings) {
    const findings = await prisma.scanFinding.findMany({
      where: { repositoryId, status: { not: "IGNORED" } },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: 10,
      select: {
        category: true,
        severity: true,
        title: true,
        ruleId: true,
        relativePath: true,
        startLine: true,
        endLine: true,
        maskedEvidence: true,
      },
    });
    for (const f of findings) {
      if (isSensitiveFilePath(f.relativePath).sensitive) continue;
      securityFindings.push(f);
    }
  }

  // 5. Fallback overview chunks for broad ARCHITECTURE / GENERAL_REPOSITORY questions
  if (plan.includeRepoOverviewFiles && candidateMap.size < 3) {
    const overviewChunks = await prisma.codeChunk.findMany({
      where: { repositoryId, indexingStatus: "INDEXED" },
      orderBy: [{ exported: "desc" }, { relativePath: "asc" }, { startLine: "asc" }],
      take: 6,
      select: {
        id: true,
        fileId: true,
        relativePath: true,
        startLine: true,
        endLine: true,
        symbolName: true,
        qualifiedName: true,
        language: true,
        chunkType: true,
        contentHash: true,
      },
    });

    for (const chunk of overviewChunks) {
      const slice = await readVerifiedFileSlice({
        repositoryId,
        relativePath: chunk.relativePath,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
      });
      if (!slice) continue;
      addCandidate({
        chunkId: chunk.id,
        fileId: chunk.fileId,
        relativePath: chunk.relativePath,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        symbolName: chunk.symbolName,
        qualifiedName: chunk.qualifiedName,
        language: chunk.language,
        chunkType: chunk.chunkType,
        retrievalMethod: "LEXICAL",
        score: 0.6,
        snippet: `// File: ${chunk.relativePath}:${chunk.startLine}-${chunk.endLine} (${chunk.language})\n${slice}`,
        contentHash: chunk.contentHash,
      });
    }
  }

  const sorted = [...candidateMap.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, maxEvidenceItems);

  const evidence: AssistantEvidenceItem[] = sorted.map((item, idx) => ({
    ...item,
    evidenceId: `E${idx + 1}`,
  }));

  return {
    metadata,
    evidence,
    dependencies,
    securityFindings,
    matchedTargetPaths: [...matchedTargetPaths],
    matchedTargetSymbols: [...matchedTargetSymbols],
  };
}
