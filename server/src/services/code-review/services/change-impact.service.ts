import path from "node:path";
import type {
  ChangeImpactAnalysisPayload,
  ImpactRiskBreakdownItem,
  ImpactRiskEstimate,
  RelevantTestFileItem,
} from "@reposentinel/shared";
import { prisma } from "../../../config/prisma.js";
import { loadGraphInputs } from "../../../modules/code-intelligence/code-intelligence.service.js";
import { AppError } from "../../../utils/app-error.js";
import {
  analyzeDependencyGraph,
  computeFileImpactFromGraph,
} from "../../code-intelligence/index.js";

export interface ImpactScoreInputs {
  directDependentCount: number;
  transitiveDependentCount: number;
  totalAffectedModules: number;
  inCycle: boolean;
  criticalFindingCount: number;
  highFindingCount: number;
  symbolCountInFile: number;
  outgoingDependencyCount: number;
}

export function computeChangeImpactRisk(inputs: ImpactScoreInputs): ImpactRiskEstimate {
  const transitiveOnlyCount = Math.max(
    0,
    inputs.transitiveDependentCount - inputs.directDependentCount,
  );

  const directPoints = Math.min(30, inputs.directDependentCount * 6);
  const transitivePoints = Math.min(20, transitiveOnlyCount * 2);
  const scopePoints = Math.min(15, Math.round(inputs.totalAffectedModules * 1.5));
  const cyclePoints = inputs.inCycle ? 15 : 0;
  const securityPoints = Math.min(
    15,
    inputs.criticalFindingCount * 8 + inputs.highFindingCount * 4,
  );
  const couplingPoints = Math.min(
    5,
    Math.floor(inputs.symbolCountInFile / 5) + (inputs.outgoingDependencyCount > 5 ? 2 : 0),
  );

  const breakdown: ImpactRiskBreakdownItem[] = [
    {
      factor: "Direct Dependents",
      value: inputs.directDependentCount,
      weight: 6,
      points: directPoints,
      description: `${inputs.directDependentCount} module(s) directly import this target (max 30 pts).`,
    },
    {
      factor: "Transitive Dependents",
      value: transitiveOnlyCount,
      weight: 2,
      points: transitivePoints,
      description: `${transitiveOnlyCount} additional module(s) depend transitively (max 20 pts).`,
    },
    {
      factor: "Affected Module Blast Radius",
      value: inputs.totalAffectedModules,
      weight: 1.5,
      points: scopePoints,
      description: `${inputs.totalAffectedModules} total module(s) in downstream/target scope (max 15 pts).`,
    },
    {
      factor: "Circular Dependency Involvement",
      value: inputs.inCycle ? 1 : 0,
      weight: 15,
      points: cyclePoints,
      description: inputs.inCycle
        ? "Target participates in a circular dependency cycle (+15 pts)."
        : "Target is not part of any circular dependency cycle (0 pts).",
    },
    {
      factor: "Open Critical/High Security Findings",
      value: inputs.criticalFindingCount + inputs.highFindingCount,
      weight: 4,
      points: securityPoints,
      description: `${inputs.criticalFindingCount} critical and ${inputs.highFindingCount} high open findings in affected files (max 15 pts).`,
    },
    {
      factor: "Symbol & Outgoing Coupling",
      value: inputs.symbolCountInFile + inputs.outgoingDependencyCount,
      weight: 1,
      points: couplingPoints,
      description: `${inputs.symbolCountInFile} AST symbols and ${inputs.outgoingDependencyCount} outgoing imports (max 5 pts).`,
    },
  ];

  const score = Math.min(
    100,
    breakdown.reduce((sum, item) => sum + item.points, 0),
  );

  const level: ImpactRiskEstimate["level"] =
    score >= 75 ? "CRITICAL" : score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW";

  return {
    score,
    level,
    disclaimer:
      "Estimated change risk derived deterministically from static dependency graph metrics and open security findings; this is not a guarantee of runtime regression probability.",
    formulaDescription:
      "Score (0–100) = min(30, directDependents*6) + min(20, transitiveOnly*2) + min(15, round(affectedModules*1.5)) + (inCycle ? 15 : 0) + min(15, critical*8 + high*4) + min(5, floor(symbols/5) + (outgoing>5 ? 2 : 0)).",
    breakdown,
  };
}

function isTestFilePath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, "/").toLowerCase();
  const base = path.posix.basename(normalized);
  return (
    /\.(?:test|spec)\.[a-z0-9]+$/.test(base) ||
    /^test_.*\.[a-z0-9]+$/.test(base) ||
    /_test\.[a-z0-9]+$/.test(base) ||
    normalized.includes("/__tests__/") ||
    normalized.startsWith("tests/") ||
    normalized.includes("/tests/")
  );
}

export async function analyzeRepositoryChangeImpact(
  repositoryId: string,
  input: { fileId?: string; symbolId?: string },
): Promise<ChangeImpactAnalysisPayload> {
  let targetFileId = input.fileId;
  let targetSymbol: ChangeImpactAnalysisPayload["targetSymbol"] = null;

  if (input.symbolId) {
    const sym = await prisma.codeSymbol.findFirst({
      where: { id: input.symbolId, repositoryId },
      select: {
        id: true,
        fileId: true,
        name: true,
        qualifiedName: true,
        kind: true,
        startLine: true,
        endLine: true,
      },
    });
    if (!sym) {
      throw new AppError({
        message: "Target symbol not found in this repository",
        statusCode: 404,
        code: "SYMBOL_NOT_FOUND",
      });
    }
    targetFileId = sym.fileId;
    targetSymbol = {
      id: sym.id,
      name: sym.name,
      qualifiedName: sym.qualifiedName,
      kind: sym.kind,
      startLine: sym.startLine,
      endLine: sym.endLine,
    };
  }

  if (!targetFileId) {
    throw new AppError({
      message: "Either fileId or symbolId must resolve to a valid repository file",
      statusCode: 400,
      code: "INVALID_IMPACT_TARGET",
    });
  }

  const targetFile = await prisma.repositoryFile.findFirst({
    where: { id: targetFileId, repositoryId },
    select: { id: true, relativePath: true, language: true },
  });

  if (!targetFile) {
    throw new AppError({
      message: "Target file not found in this repository",
      statusCode: 404,
      code: "REPOSITORY_FILE_NOT_FOUND",
    });
  }

  const { modules, internalEdges } = await loadGraphInputs(repositoryId);
  const fullGraph = analyzeDependencyGraph(modules, internalEdges);
  const impact = computeFileImpactFromGraph(modules, internalEdges, targetFile.id);

  const affectedFileIds = new Set<string>([
    targetFile.id,
    ...impact.transitiveDependents.map((d) => d.fileId),
  ]);
  const affectedPaths = [
    targetFile.relativePath,
    ...impact.transitiveDependents.map((d) => d.relativePath),
  ];

  const [relatedSymbols, securityFindings, allRepoFiles] = await Promise.all([
    prisma.codeSymbol.findMany({
      where: {
        repositoryId,
        fileId: { in: [...affectedFileIds] },
        kind: { not: "IMPORT" },
      },
      orderBy: [{ relativePath: "asc" }, { startLine: "asc" }],
      take: 40,
      select: {
        id: true,
        name: true,
        qualifiedName: true,
        kind: true,
        relativePath: true,
        startLine: true,
        endLine: true,
      },
    }),
    prisma.scanFinding.findMany({
      where: {
        repositoryId,
        relativePath: { in: affectedPaths },
        status: { in: ["OPEN", "CONFIRMED"] },
      },
      orderBy: [{ severity: "asc" }, { startLine: "asc" }],
      take: 30,
      select: {
        id: true,
        category: true,
        severity: true,
        title: true,
        relativePath: true,
        startLine: true,
        status: true,
      },
    }),
    prisma.repositoryFile.findMany({
      where: { repositoryId, isGenerated: false },
      select: { id: true, relativePath: true, language: true },
    }),
  ]);

  const cyclesInvolvingTarget = fullGraph.cycles.filter((cycle) =>
    cycle.files.some((f) => f.fileId === targetFile.id),
  );

  const dependentIdSet = new Set(impact.transitiveDependents.map((d) => d.fileId));
  const targetStem = path.posix
    .basename(targetFile.relativePath)
    .replace(/\.[a-z0-9]+$/i, "")
    .toLowerCase();

  const relevantTestFiles: RelevantTestFileItem[] = [];
  for (const file of allRepoFiles) {
    if (!isTestFilePath(file.relativePath)) continue;
    if (dependentIdSet.has(file.id)) {
      relevantTestFiles.push({
        fileId: file.id,
        relativePath: file.relativePath,
        language: file.language,
        matchBasis: "IMPORT_GRAPH",
      });
    } else if (
      targetStem.length >= 3 &&
      path.posix.basename(file.relativePath).toLowerCase().includes(targetStem)
    ) {
      relevantTestFiles.push({
        fileId: file.id,
        relativePath: file.relativePath,
        language: file.language,
        matchBasis: "FILENAME_CONVENTION",
      });
    }
  }

  const targetNode = fullGraph.nodes.find((n) => n.fileId === targetFile.id);
  const criticalCount = securityFindings.filter((f) => f.severity === "CRITICAL").length;
  const highCount = securityFindings.filter((f) => f.severity === "HIGH").length;

  const impactRisk = computeChangeImpactRisk({
    directDependentCount: impact.directDependents.length,
    transitiveDependentCount: impact.transitiveDependents.length,
    totalAffectedModules: affectedFileIds.size,
    inCycle: Boolean(targetNode?.inCycle || cyclesInvolvingTarget.length > 0),
    criticalFindingCount: criticalCount,
    highFindingCount: highCount,
    symbolCountInFile: targetNode?.symbolCount ?? 0,
    outgoingDependencyCount: targetNode?.outgoingCount ?? 0,
  });

  return {
    repositoryId,
    targetFile: {
      fileId: targetFile.id,
      relativePath: targetFile.relativePath,
      language: targetFile.language,
    },
    targetSymbol,
    directDependents: impact.directDependents,
    transitiveDependents: impact.transitiveDependents,
    directDependencies: impact.directDependencies,
    transitiveDependencies: impact.transitiveDependencies,
    relatedSymbols,
    cyclesInvolvingTarget,
    affectedSecurityFindings: securityFindings,
    relevantTestFiles: relevantTestFiles.slice(0, 20),
    impactRisk,
  };
}
