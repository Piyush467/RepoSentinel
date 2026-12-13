import type { Prisma } from "@prisma/client";
import type {
  CircularDependenciesPayload,
  CircularDependencyCycle,
  CodeDependenciesQuery,
  CodeDependencyItem,
  CodeIntelligenceLanguageStat,
  CodeIntelligenceRunSummary,
  CodeIntelligenceStatus,
  CodeIntelligenceSummary,
  CodeSymbolItem,
  CodeSymbolsQuery,
  DependencyGraphData,
  DependencyGraphQuery,
  FileCodeIntelligencePayload,
  FileImpactPayload,
  PaginatedCodeDependencies,
  PaginatedCodeSymbols,
} from "@reposentinel/shared";
import { prisma } from "../../config/prisma.js";
import { enqueueCodeIntelligenceJob } from "../../queues/code-intelligence.queue.js";
import {
  analyzeDependencyGraph,
  computeFileImpactFromGraph,
  resolveParserLanguage,
  type GraphEdgeInput,
  type GraphModuleInput,
} from "../../services/code-intelligence/index.js";
import { AppError } from "../../utils/app-error.js";

const ACTIVE_CI_STATUSES = new Set<CodeIntelligenceStatus>([
  "PENDING",
  "DISCOVERING_FILES",
  "PARSING",
  "RESOLVING_DEPENDENCIES",
  "BUILDING_GRAPH",
]);

const RUN_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  status: true,
  parserVersion: true,
  filesScanned: true,
  filesParsed: true,
  filesSkipped: true,
  parseErrorCount: true,
  symbolCount: true,
  dependencyCount: true,
  internalDependencyCount: true,
  externalDependencyCount: true,
  unresolvedDependencyCount: true,
  cycleCount: true,
  errorMessage: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedRun = Prisma.CodeIntelligenceRunGetPayload<{
  select: typeof RUN_PUBLIC_SELECT;
}>;

const SYMBOL_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  fileId: true,
  relativePath: true,
  name: true,
  kind: true,
  language: true,
  qualifiedName: true,
  startLine: true,
  startColumn: true,
  endLine: true,
  endColumn: true,
  parentSymbolId: true,
  parentSymbolName: true,
  exported: true,
  isDefaultExport: true,
  signature: true,
  identityHash: true,
} as const;

type SelectedSymbol = Prisma.CodeSymbolGetPayload<{
  select: typeof SYMBOL_PUBLIC_SELECT;
}>;

const DEPENDENCY_PUBLIC_SELECT = {
  id: true,
  repositoryId: true,
  sourceFileId: true,
  targetFileId: true,
  sourcePath: true,
  targetPath: true,
  rawSpecifier: true,
  importedNames: true,
  dependencyType: true,
  resolutionStatus: true,
  startLine: true,
  startColumn: true,
} as const;

type SelectedDependency = Prisma.CodeDependencyGetPayload<{
  select: typeof DEPENDENCY_PUBLIC_SELECT;
}>;

function toRunSummary(run: SelectedRun): CodeIntelligenceRunSummary {
  return {
    id: run.id,
    repositoryId: run.repositoryId,
    status: run.status,
    parserVersion: run.parserVersion,
    filesScanned: run.filesScanned,
    filesParsed: run.filesParsed,
    filesSkipped: run.filesSkipped,
    parseErrorCount: run.parseErrorCount,
    symbolCount: run.symbolCount,
    dependencyCount: run.dependencyCount,
    internalDependencyCount: run.internalDependencyCount,
    externalDependencyCount: run.externalDependencyCount,
    unresolvedDependencyCount: run.unresolvedDependencyCount,
    cycleCount: run.cycleCount,
    errorMessage: run.errorMessage,
    startedAt: run.startedAt ? run.startedAt.toISOString() : null,
    completedAt: run.completedAt ? run.completedAt.toISOString() : null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

function toSymbolItem(sym: SelectedSymbol): CodeSymbolItem {
  return {
    id: sym.id,
    repositoryId: sym.repositoryId,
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
    parentSymbolId: sym.parentSymbolId,
    parentSymbolName: sym.parentSymbolName,
    exported: sym.exported,
    isDefaultExport: sym.isDefaultExport,
    signature: sym.signature,
    identityHash: sym.identityHash,
  };
}

function normalizeImportedNames(raw: Prisma.JsonValue): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string");
}

function toDependencyItem(dep: SelectedDependency): CodeDependencyItem {
  return {
    id: dep.id,
    repositoryId: dep.repositoryId,
    sourceFileId: dep.sourceFileId,
    targetFileId: dep.targetFileId,
    sourcePath: dep.sourcePath,
    targetPath: dep.targetPath,
    rawSpecifier: dep.rawSpecifier,
    importedNames: normalizeImportedNames(dep.importedNames),
    dependencyType: dep.dependencyType,
    resolutionStatus: dep.resolutionStatus,
    startLine: dep.startLine,
    startColumn: dep.startColumn,
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: {
      id: true,
      status: true,
      codeIntelligenceStatus: true,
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

export async function loadGraphInputs(repositoryId: string): Promise<{
  modules: GraphModuleInput[];
  internalEdges: GraphEdgeInput[];
  moduleMap: Map<string, GraphModuleInput>;
}> {
  const [files, symbolCounts, internalDeps] = await Promise.all([
    prisma.repositoryFile.findMany({
      where: { repositoryId },
      select: {
        id: true,
        relativePath: true,
        extension: true,
        language: true,
        isAnalyzable: true,
      },
    }),
    prisma.codeSymbol.groupBy({
      by: ["fileId"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.codeDependency.findMany({
      where: {
        repositoryId,
        resolutionStatus: "INTERNAL_RESOLVED",
        targetFileId: { not: null },
      },
      select: DEPENDENCY_PUBLIC_SELECT,
    }),
  ]);

  const countByFileId = new Map(symbolCounts.map((row) => [row.fileId, row._count._all]));
  const referencedTargetIds = new Set(
    internalDeps.map((d) => d.targetFileId).filter((id): id is string => Boolean(id)),
  );
  const referencedSourceIds = new Set(internalDeps.map((d) => d.sourceFileId));

  const modules: GraphModuleInput[] = [];
  const moduleMap = new Map<string, GraphModuleInput>();

  for (const file of files) {
    const isParsedCandidate = file.isAnalyzable && resolveParserLanguage(file.extension) !== null;
    if (isParsedCandidate || referencedTargetIds.has(file.id) || referencedSourceIds.has(file.id)) {
      const mod: GraphModuleInput = {
        fileId: file.id,
        relativePath: file.relativePath,
        language: file.language,
        symbolCount: countByFileId.get(file.id) ?? 0,
      };
      modules.push(mod);
      moduleMap.set(mod.fileId, mod);
    }
  }

  const internalEdges: GraphEdgeInput[] = internalDeps
    .filter(
      (dep): dep is typeof dep & { targetFileId: string; targetPath: string } =>
        dep.targetFileId !== null && dep.targetPath !== null,
    )
    .map((dep) => ({
      id: dep.id,
      sourceFileId: dep.sourceFileId,
      targetFileId: dep.targetFileId,
      sourcePath: dep.sourcePath,
      targetPath: dep.targetPath,
      rawSpecifier: dep.rawSpecifier,
      importedNames: normalizeImportedNames(dep.importedNames),
      dependencyType: dep.dependencyType,
    }));

  return { modules, internalEdges, moduleMap };
}

export async function getOwnedCodeIntelligenceStatus(
  ownerId: string,
  repositoryId: string,
): Promise<{ repositoryId: string; latestRun: CodeIntelligenceRunSummary | null }> {
  await assertOwnedRepository(ownerId, repositoryId);

  const latestRun = await prisma.codeIntelligenceRun.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: RUN_PUBLIC_SELECT,
  });

  return {
    repositoryId,
    latestRun: latestRun ? toRunSummary(latestRun) : null,
  };
}

export async function triggerOwnedCodeIntelligenceAnalysis(
  ownerId: string,
  repositoryId: string,
): Promise<{ run: CodeIntelligenceRunSummary; alreadyRunning: boolean }> {
  const repository = await assertOwnedRepository(ownerId, repositoryId);

  if (repository.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must be completed before running code intelligence",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  const latestRun = await prisma.codeIntelligenceRun.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: RUN_PUBLIC_SELECT,
  });

  if (latestRun && ACTIVE_CI_STATUSES.has(latestRun.status)) {
    return {
      run: toRunSummary(latestRun),
      alreadyRunning: true,
    };
  }

  const createdRun = await prisma.$transaction(async (tx) => {
    await tx.repository.update({
      where: { id: repositoryId },
      data: { codeIntelligenceStatus: "PENDING" },
    });

    return tx.codeIntelligenceRun.create({
      data: {
        repositoryId,
        status: "PENDING",
      },
      select: RUN_PUBLIC_SELECT,
    });
  });

  try {
    const bullJobId = await enqueueCodeIntelligenceJob({
      repositoryId,
      runId: createdRun.id,
    });

    await prisma.codeIntelligenceRun.update({
      where: { id: createdRun.id },
      data: { bullJobId },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to enqueue code intelligence job";
    await prisma.$transaction([
      prisma.repository.update({
        where: { id: repositoryId },
        data: { codeIntelligenceStatus: "FAILED" },
      }),
      prisma.codeIntelligenceRun.update({
        where: { id: createdRun.id },
        data: { status: "FAILED", errorMessage: msg },
      }),
    ]);

    throw new AppError({
      message: "Unable to queue code intelligence analysis. Ensure Redis is running.",
      statusCode: 503,
      code: "CODE_INTELLIGENCE_QUEUE_UNAVAILABLE",
    });
  }

  return {
    run: toRunSummary(createdRun),
    alreadyRunning: false,
  };
}

export async function getOwnedCodeIntelligenceSummary(
  ownerId: string,
  repositoryId: string,
): Promise<CodeIntelligenceSummary> {
  await assertOwnedRepository(ownerId, repositoryId);

  const latestRun = await prisma.codeIntelligenceRun.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: RUN_PUBLIC_SELECT,
  });

  if (!latestRun) {
    return {
      repositoryId,
      hasAnalysis: false,
      latestRun: null,
      totalModules: 0,
      internalEdgeCount: 0,
      externalImportCount: 0,
      unresolvedImportCount: 0,
      unsupportedImportCount: 0,
      orphanFileCount: 0,
      languageBreakdown: [],
      topOutgoingFiles: [],
      topIncomingFiles: [],
    };
  }

  const [graphInputs, depStatusCounts, symbolsByLanguage, filesByLanguage] = await Promise.all([
    loadGraphInputs(repositoryId),
    prisma.codeDependency.groupBy({
      by: ["resolutionStatus"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.codeSymbol.groupBy({
      by: ["language"],
      where: { repositoryId },
      _count: { _all: true },
    }),
    prisma.repositoryFile.findMany({
      where: { repositoryId, isAnalyzable: true },
      select: { extension: true, language: true },
    }),
  ]);

  const graphAnalysis = analyzeDependencyGraph(graphInputs.modules, graphInputs.internalEdges);
  const statusMap = new Map(depStatusCounts.map((d) => [d.resolutionStatus, d._count._all]));
  const symbolCountByLang = new Map(symbolsByLanguage.map((s) => [s.language, s._count._all]));

  const parsedFileCountByLang = new Map<string, number>();
  for (const f of filesByLanguage) {
    if (resolveParserLanguage(f.extension) !== null) {
      parsedFileCountByLang.set(f.language, (parsedFileCountByLang.get(f.language) ?? 0) + 1);
    }
  }

  const languages = new Set([...parsedFileCountByLang.keys(), ...symbolCountByLang.keys()]);
  const languageBreakdown: CodeIntelligenceLanguageStat[] = [...languages]
    .map((language) => ({
      language,
      parsedFiles: parsedFileCountByLang.get(language) ?? 0,
      symbolCount: symbolCountByLang.get(language) ?? 0,
    }))
    .sort((a, b) => b.symbolCount - a.symbolCount || a.language.localeCompare(b.language));

  return {
    repositoryId,
    hasAnalysis: true,
    latestRun: toRunSummary(latestRun),
    totalModules: graphAnalysis.totalModules,
    internalEdgeCount: graphAnalysis.internalEdgeCount,
    externalImportCount: statusMap.get("EXTERNAL_PACKAGE") ?? 0,
    unresolvedImportCount: statusMap.get("UNRESOLVED") ?? 0,
    unsupportedImportCount: statusMap.get("UNSUPPORTED") ?? 0,
    orphanFileCount: graphAnalysis.orphanFileCount,
    languageBreakdown,
    topOutgoingFiles: graphAnalysis.topOutgoingFiles,
    topIncomingFiles: graphAnalysis.topIncomingFiles,
  };
}

export async function listOwnedRepositorySymbols(
  ownerId: string,
  repositoryId: string,
  query: CodeSymbolsQuery,
): Promise<PaginatedCodeSymbols> {
  await assertOwnedRepository(ownerId, repositoryId);

  const where: Prisma.CodeSymbolWhereInput = {
    repositoryId,
    ...(query.language ? { language: query.language } : {}),
    ...(query.kind ? { kind: query.kind } : {}),
    ...(query.exportedOnly !== undefined ? { exported: query.exportedOnly } : {}),
    ...(query.filePath ? { relativePath: { contains: query.filePath, mode: "insensitive" } } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: "insensitive" } },
            { qualifiedName: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [totalItems, rows] = await prisma.$transaction([
    prisma.codeSymbol.count({ where }),
    prisma.codeSymbol.findMany({
      where,
      orderBy: [{ relativePath: "asc" }, { startLine: "asc" }, { startColumn: "asc" }],
      skip,
      take: query.limit,
      select: SYMBOL_PUBLIC_SELECT,
    }),
  ]);

  return {
    items: rows.map(toSymbolItem),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems,
      totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit),
    },
  };
}

export async function getOwnedSymbolDetail(
  ownerId: string,
  repositoryId: string,
  symbolId: string,
): Promise<CodeSymbolItem> {
  await assertOwnedRepository(ownerId, repositoryId);

  const symbol = await prisma.codeSymbol.findFirst({
    where: { id: symbolId, repositoryId },
    select: SYMBOL_PUBLIC_SELECT,
  });

  if (!symbol) {
    throw new AppError({
      message: "Symbol not found",
      statusCode: 404,
      code: "SYMBOL_NOT_FOUND",
    });
  }

  return toSymbolItem(symbol);
}

export async function getOwnedFileCodeIntelligence(
  ownerId: string,
  repositoryId: string,
  fileId: string,
): Promise<FileCodeIntelligencePayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const file = await prisma.repositoryFile.findFirst({
    where: { id: fileId, repositoryId },
    select: {
      id: true,
      relativePath: true,
      language: true,
      sizeBytes: true,
      lineCount: true,
    },
  });

  if (!file) {
    throw new AppError({
      message: "Repository file not found",
      statusCode: 404,
      code: "REPOSITORY_FILE_NOT_FOUND",
    });
  }

  const [symbols, dependencies, graphInputs] = await Promise.all([
    prisma.codeSymbol.findMany({
      where: { repositoryId, fileId },
      orderBy: [{ startLine: "asc" }, { startColumn: "asc" }],
      select: SYMBOL_PUBLIC_SELECT,
    }),
    prisma.codeDependency.findMany({
      where: { repositoryId, sourceFileId: fileId },
      orderBy: [{ startLine: "asc" }, { startColumn: "asc" }],
      select: DEPENDENCY_PUBLIC_SELECT,
    }),
    loadGraphInputs(repositoryId),
  ]);

  const impact = computeFileImpactFromGraph(graphInputs.modules, graphInputs.internalEdges, fileId);

  return {
    repositoryId,
    file,
    symbols: symbols.map(toSymbolItem),
    dependencies: dependencies.map(toDependencyItem),
    directDependents: impact.directDependents,
  };
}

export async function listOwnedRepositoryDependencies(
  ownerId: string,
  repositoryId: string,
  query: CodeDependenciesQuery,
): Promise<PaginatedCodeDependencies> {
  await assertOwnedRepository(ownerId, repositoryId);

  const where: Prisma.CodeDependencyWhereInput = {
    repositoryId,
    ...(query.resolutionStatus ? { resolutionStatus: query.resolutionStatus } : {}),
    ...(query.dependencyType ? { dependencyType: query.dependencyType } : {}),
    ...(query.sourcePath
      ? { sourcePath: { contains: query.sourcePath, mode: "insensitive" } }
      : {}),
    ...(query.search
      ? {
          OR: [
            { rawSpecifier: { contains: query.search, mode: "insensitive" } },
            { sourcePath: { contains: query.search, mode: "insensitive" } },
            { targetPath: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const skip = (query.page - 1) * query.limit;

  const [totalItems, rows] = await prisma.$transaction([
    prisma.codeDependency.count({ where }),
    prisma.codeDependency.findMany({
      where,
      orderBy: [{ sourcePath: "asc" }, { startLine: "asc" }],
      skip,
      take: query.limit,
      select: DEPENDENCY_PUBLIC_SELECT,
    }),
  ]);

  return {
    items: rows.map(toDependencyItem),
    pagination: {
      page: query.page,
      limit: query.limit,
      totalItems,
      totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit),
    },
  };
}

export async function getOwnedRepositoryDependencyGraph(
  ownerId: string,
  repositoryId: string,
  query: DependencyGraphQuery,
): Promise<DependencyGraphData> {
  await assertOwnedRepository(ownerId, repositoryId);

  const { modules, internalEdges } = await loadGraphInputs(repositoryId);
  const fullGraph = analyzeDependencyGraph(modules, internalEdges);

  if (fullGraph.nodes.length <= query.maxNodes) {
    return {
      repositoryId,
      totalNodes: fullGraph.nodes.length,
      totalEdges: fullGraph.edges.length,
      truncated: false,
      nodes: fullGraph.nodes,
      edges: fullGraph.edges,
    };
  }

  // Prioritize connected / cyclic nodes first so large graphs remain informative
  const rankedNodes = [...fullGraph.nodes]
    .sort(
      (a, b) =>
        Number(b.inCycle) - Number(a.inCycle) ||
        b.incomingCount + b.outgoingCount - (a.incomingCount + a.outgoingCount) ||
        a.relativePath.localeCompare(b.relativePath),
    )
    .slice(0, query.maxNodes);

  const keptIds = new Set(rankedNodes.map((n) => n.fileId));
  const filteredEdges = fullGraph.edges.filter(
    (e) => keptIds.has(e.sourceFileId) && keptIds.has(e.targetFileId),
  );

  return {
    repositoryId,
    totalNodes: fullGraph.nodes.length,
    totalEdges: fullGraph.edges.length,
    truncated: true,
    nodes: rankedNodes,
    edges: filteredEdges,
  };
}

export async function getOwnedRepositoryCircularDependencies(
  ownerId: string,
  repositoryId: string,
): Promise<CircularDependenciesPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const latestRun = await prisma.codeIntelligenceRun.findFirst({
    where: { repositoryId },
    orderBy: { createdAt: "desc" },
    select: { cycles: true, cycleCount: true },
  });

  if (latestRun && Array.isArray(latestRun.cycles)) {
    return {
      repositoryId,
      cycleCount: latestRun.cycleCount,
      cycles: latestRun.cycles as unknown as CircularDependencyCycle[],
    };
  }

  const { modules, internalEdges } = await loadGraphInputs(repositoryId);
  const analysis = analyzeDependencyGraph(modules, internalEdges);

  return {
    repositoryId,
    cycleCount: analysis.cycleCount,
    cycles: analysis.cycles,
  };
}

export async function getOwnedRepositoryFileImpact(
  ownerId: string,
  repositoryId: string,
  fileId: string,
): Promise<FileImpactPayload> {
  await assertOwnedRepository(ownerId, repositoryId);

  const targetFile = await prisma.repositoryFile.findFirst({
    where: { id: fileId, repositoryId },
    select: { id: true, relativePath: true, language: true },
  });

  if (!targetFile) {
    throw new AppError({
      message: "Repository file not found",
      statusCode: 404,
      code: "REPOSITORY_FILE_NOT_FOUND",
    });
  }

  const { modules, internalEdges } = await loadGraphInputs(repositoryId);
  const impact = computeFileImpactFromGraph(modules, internalEdges, fileId);

  return {
    repositoryId,
    targetFile: {
      fileId: targetFile.id,
      relativePath: targetFile.relativePath,
      language: targetFile.language,
    },
    direction: "SOURCE_TO_IMPORTED_MODULE",
    directDependents: impact.directDependents,
    transitiveDependents: impact.transitiveDependents,
    directDependencies: impact.directDependencies,
    transitiveDependencies: impact.transitiveDependencies,
  };
}
