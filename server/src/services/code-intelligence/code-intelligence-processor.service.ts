import path from "node:path";
import type { CodeIntelligenceStatus } from "@reposentinel/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma.js";
import { logger } from "../../utils/logger.js";
import {
  resolveRepositoryStorageDir,
  assertStrictChildWithinBase,
} from "../repository-ingestion/storage.service.js";
import {
  loadRepositoryTsConfig,
  resolveRepositoryImports,
  type IndexedRepoFile,
} from "./dependencies/dependency-resolver.js";
import { analyzeDependencyGraph } from "./graph/dependency-graph.service.js";
import { parseRepositorySourceFile } from "./parser/ast-parser.js";
import { PARSER_VERSION, resolveParserLanguage } from "./parser/tree-sitter-loader.js";
import type { ExtractedImportDraft, ExtractedSymbolDraft } from "./types.js";

export interface CodeIntelligenceJobPayload {
  repositoryId: string;
  runId: string;
}

const DB_BATCH_SIZE = 500;

interface ParseErrorRecord {
  relativePath: string;
  message: string;
}

async function updateRunStage(
  repositoryId: string,
  runId: string,
  status: CodeIntelligenceStatus,
  extra?: { startedAt?: Date },
): Promise<void> {
  await prisma.$transaction([
    prisma.repository.updateMany({
      where: { id: repositoryId },
      data: { codeIntelligenceStatus: status },
    }),
    prisma.codeIntelligenceRun.update({
      where: { id: runId },
      data: {
        status,
        errorMessage: null,
        ...(extra?.startedAt ? { startedAt: extra.startedAt } : {}),
      },
    }),
  ]);
}

export async function processCodeIntelligenceJob(
  payload: CodeIntelligenceJobPayload,
): Promise<void> {
  const { repositoryId, runId } = payload;

  const repository = await prisma.repository.findUnique({
    where: { id: repositoryId },
    select: {
      id: true,
      status: true,
      storagePath: true,
    },
  });

  if (!repository || repository.status !== "COMPLETED") {
    logger.warn("Skipping code intelligence job for missing or unready repository", {
      repositoryId,
      runId,
    });
    return;
  }

  const startedAt = new Date();

  try {
    await updateRunStage(repositoryId, runId, "DISCOVERING_FILES", { startedAt });

    const repositoryRootDir = resolveRepositoryStorageDir(repositoryId);

    const repoFiles = await prisma.repositoryFile.findMany({
      where: { repositoryId },
      orderBy: { relativePath: "asc" },
      select: {
        id: true,
        relativePath: true,
        extension: true,
        language: true,
        isAnalyzable: true,
      },
    });

    const supportedFiles = repoFiles.filter(
      (f) => f.isAnalyzable && resolveParserLanguage(f.extension) !== null,
    );
    const filesScanned = repoFiles.length;
    const filesSkipped = filesScanned - supportedFiles.length;

    await updateRunStage(repositoryId, runId, "PARSING");

    const fileIdByPath = new Map<string, string>();
    const allExtractedSymbols: Array<ExtractedSymbolDraft & { fileId: string }> = [];
    const allExtractedImports: ExtractedImportDraft[] = [];
    const symbolCountByFileId = new Map<string, number>();
    const parseErrors: ParseErrorRecord[] = [];
    let filesParsed = 0;

    for (const file of supportedFiles) {
      fileIdByPath.set(file.relativePath, file.id);
      const absolutePath = assertStrictChildWithinBase(
        repositoryRootDir,
        path.join(repositoryRootDir, file.relativePath),
      );

      try {
        const parsed = await parseRepositorySourceFile({
          absolutePath,
          relativePath: file.relativePath,
          extension: file.extension,
        });

        if (!parsed) {
          continue;
        }

        filesParsed += 1;
        if (parsed.hasSyntaxErrors) {
          parseErrors.push({
            relativePath: file.relativePath,
            message: "Tree-sitter detected syntax errors; partial symbols extracted",
          });
        }

        symbolCountByFileId.set(file.id, parsed.symbols.length);
        for (const sym of parsed.symbols) {
          allExtractedSymbols.push({
            ...sym,
            fileId: file.id,
          });
        }

        for (const imp of parsed.imports) {
          allExtractedImports.push(imp);
        }
      } catch (fileError) {
        parseErrors.push({
          relativePath: file.relativePath,
          message: fileError instanceof Error ? fileError.message : String(fileError),
        });
      }
    }

    await updateRunStage(repositoryId, runId, "RESOLVING_DEPENDENCIES");

    const tsConfig = await loadRepositoryTsConfig(repositoryRootDir);
    const indexedRepoFiles: IndexedRepoFile[] = repoFiles.map((f) => ({
      id: f.id,
      relativePath: f.relativePath,
      language: f.language,
    }));

    const resolvedDependencies = resolveRepositoryImports({
      files: indexedRepoFiles,
      extractedImports: allExtractedImports,
      tsConfig,
    });

    await updateRunStage(repositoryId, runId, "BUILDING_GRAPH");

    const moduleInputs = supportedFiles.map((file) => ({
      fileId: file.id,
      relativePath: file.relativePath,
      language: file.language,
      symbolCount: symbolCountByFileId.get(file.id) ?? 0,
    }));

    // Also include non-supported internal targets (e.g. JSON files imported by TS) in module nodes
    const moduleIdsPresent = new Set(moduleInputs.map((m) => m.fileId));
    const repoFileById = new Map(repoFiles.map((f) => [f.id, f]));
    for (const dep of resolvedDependencies) {
      if (dep.targetFileId && !moduleIdsPresent.has(dep.targetFileId)) {
        const targetFile = repoFileById.get(dep.targetFileId);
        if (targetFile) {
          moduleInputs.push({
            fileId: targetFile.id,
            relativePath: targetFile.relativePath,
            language: targetFile.language,
            symbolCount: 0,
          });
          moduleIdsPresent.add(targetFile.id);
        }
      }
    }

    const internalEdges = resolvedDependencies
      .filter(
        (dep): dep is typeof dep & { targetFileId: string; targetPath: string } =>
          dep.resolutionStatus === "INTERNAL_RESOLVED" &&
          dep.targetFileId !== null &&
          dep.targetPath !== null,
      )
      .map((dep, idx) => ({
        id: `edge-${idx + 1}`,
        sourceFileId: dep.sourceFileId,
        targetFileId: dep.targetFileId,
        sourcePath: dep.sourcePath,
        targetPath: dep.targetPath,
        rawSpecifier: dep.rawSpecifier,
        importedNames: dep.importedNames,
        dependencyType: dep.dependencyType,
      }));

    const graphAnalysis = analyzeDependencyGraph(moduleInputs, internalEdges);

    const internalDependencyCount = internalEdges.length;
    const externalDependencyCount = resolvedDependencies.filter(
      (d) => d.resolutionStatus === "EXTERNAL_PACKAGE",
    ).length;
    const unresolvedDependencyCount = resolvedDependencies.filter(
      (d) => d.resolutionStatus === "UNRESOLVED",
    ).length;

    const finalStatus: CodeIntelligenceStatus = parseErrors.length > 0 ? "PARTIAL" : "COMPLETED";
    const completedAt = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.codeDependency.deleteMany({ where: { repositoryId } });
      await tx.codeSymbol.deleteMany({ where: { repositoryId } });

      for (let i = 0; i < allExtractedSymbols.length; i += DB_BATCH_SIZE) {
        const batch = allExtractedSymbols.slice(i, i + DB_BATCH_SIZE);
        await tx.codeSymbol.createMany({
          data: batch.map((sym) => ({
            repositoryId,
            fileId: sym.fileId,
            relativePath: sym.relativePath,
            name: sym.name,
            kind: sym.kind,
            language: sym.language,
            qualifiedName: sym.qualifiedName,
            startLine: sym.startLine,
            startColumn: sym.startColumn,
            endLine: sym.endLine,
            endColumn: sym.endColumn,
            parentSymbolId: null,
            parentSymbolName: sym.parentSymbolName,
            exported: sym.exported,
            isDefaultExport: sym.isDefaultExport,
            signature: sym.signature,
            identityHash: sym.identityHash,
          })),
        });
      }

      // Resolve temp parentSymbolId references cleanly to actual persisted CodeSymbol IDs
      const persistedSymbols = await tx.codeSymbol.findMany({
        where: { repositoryId },
        select: { id: true, identityHash: true },
      });
      const persistedIdByHash = new Map(persistedSymbols.map((s) => [s.identityHash, s.id]));
      const hashByTempId = new Map(allExtractedSymbols.map((s) => [s.tempId, s.identityHash]));

      const parentUpdates: Array<{ childId: string; parentId: string }> = [];
      for (const sym of allExtractedSymbols) {
        if (!sym.parentTempId) continue;
        const parentHash = hashByTempId.get(sym.parentTempId);
        const parentId = parentHash ? persistedIdByHash.get(parentHash) : undefined;
        const childId = persistedIdByHash.get(sym.identityHash);
        if (childId && parentId) {
          parentUpdates.push({ childId, parentId });
        }
      }

      const childrenByParent = new Map<string, string[]>();
      for (const item of parentUpdates) {
        const list = childrenByParent.get(item.parentId) ?? [];
        list.push(item.childId);
        childrenByParent.set(item.parentId, list);
      }

      for (const [parentId, childIds] of childrenByParent.entries()) {
        await tx.codeSymbol.updateMany({
          where: { id: { in: childIds } },
          data: { parentSymbolId: parentId },
        });
      }

      for (let i = 0; i < resolvedDependencies.length; i += DB_BATCH_SIZE) {
        const batch = resolvedDependencies.slice(i, i + DB_BATCH_SIZE);
        await tx.codeDependency.createMany({
          data: batch.map((dep) => ({
            repositoryId,
            sourceFileId: dep.sourceFileId,
            targetFileId: dep.targetFileId,
            sourcePath: dep.sourcePath,
            targetPath: dep.targetPath,
            rawSpecifier: dep.rawSpecifier,
            importedNames: dep.importedNames as unknown as Prisma.InputJsonValue,
            dependencyType: dep.dependencyType,
            resolutionStatus: dep.resolutionStatus,
            startLine: dep.startLine,
            startColumn: dep.startColumn,
            identityHash: dep.identityHash,
          })),
        });
      }

      await tx.repository.update({
        where: { id: repositoryId },
        data: { codeIntelligenceStatus: finalStatus },
      });

      await tx.codeIntelligenceRun.update({
        where: { id: runId },
        data: {
          status: finalStatus,
          parserVersion: PARSER_VERSION,
          filesScanned,
          filesParsed,
          filesSkipped,
          parseErrorCount: parseErrors.length,
          symbolCount: allExtractedSymbols.length,
          dependencyCount: resolvedDependencies.length,
          internalDependencyCount,
          externalDependencyCount,
          unresolvedDependencyCount,
          cycleCount: graphAnalysis.cycleCount,
          cycles: graphAnalysis.cycles as unknown as Prisma.InputJsonValue,
          errorDetails:
            parseErrors.length > 0
              ? (parseErrors.slice(0, 100) as unknown as Prisma.InputJsonValue)
              : undefined,
          completedAt,
        },
      });
    });

    logger.info("Code intelligence analysis completed", {
      repositoryId,
      runId,
      status: finalStatus,
      filesParsed,
      symbolCount: allExtractedSymbols.length,
      dependencyCount: resolvedDependencies.length,
      cycleCount: graphAnalysis.cycleCount,
    });
  } catch (error) {
    const safeMessage = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    const completedAt = new Date();

    await prisma.$transaction([
      prisma.repository.updateMany({
        where: { id: repositoryId },
        data: { codeIntelligenceStatus: "FAILED" },
      }),
      prisma.codeIntelligenceRun.updateMany({
        where: { id: runId },
        data: {
          status: "FAILED",
          errorMessage: safeMessage,
          completedAt,
        },
      }),
    ]);

    logger.error("Code intelligence analysis failed", {
      repositoryId,
      runId,
      error: safeMessage,
    });

    throw error;
  }
}
