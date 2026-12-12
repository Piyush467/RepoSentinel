import type {
  CircularDependencyCycle,
  DependencyGraphEdge,
  DependencyGraphNode,
  DependencyType,
  FileImpactNode,
  ModuleDegreeStat,
} from "@reposentinel/shared";

export interface GraphModuleInput {
  fileId: string;
  relativePath: string;
  language: string;
  symbolCount: number;
}

export interface GraphEdgeInput {
  id: string;
  sourceFileId: string;
  targetFileId: string;
  sourcePath: string;
  targetPath: string;
  rawSpecifier: string;
  importedNames: string[];
  dependencyType: DependencyType;
}

export interface GraphAnalysisResult {
  totalModules: number;
  internalEdgeCount: number;
  orphanFileCount: number;
  cycleCount: number;
  cycles: CircularDependencyCycle[];
  nodes: DependencyGraphNode[];
  edges: DependencyGraphEdge[];
  topOutgoingFiles: ModuleDegreeStat[];
  topIncomingFiles: ModuleDegreeStat[];
}

export function detectStronglyConnectedCycles(
  moduleIds: string[],
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];

  function strongConnect(nodeId: string): void {
    indices.set(nodeId, index);
    lowlink.set(nodeId, index);
    index += 1;
    stack.push(nodeId);
    onStack.add(nodeId);

    const neighbors = adjacency.get(nodeId);
    if (neighbors) {
      for (const neighborId of neighbors) {
        if (!indices.has(neighborId)) {
          strongConnect(neighborId);
          lowlink.set(nodeId, Math.min(lowlink.get(nodeId)!, lowlink.get(neighborId)!));
        } else if (onStack.has(neighborId)) {
          lowlink.set(nodeId, Math.min(lowlink.get(nodeId)!, indices.get(neighborId)!));
        }
      }
    }

    if (lowlink.get(nodeId) === indices.get(nodeId)) {
      const component: string[] = [];
      while (true) {
        const popped = stack.pop()!;
        onStack.delete(popped);
        component.push(popped);
        if (popped === nodeId) break;
      }

      if (component.length > 1) {
        cycles.push(component);
      } else if (component.length === 1) {
        const single = component[0]!;
        if (adjacency.get(single)?.has(single)) {
          cycles.push(component);
        }
      }
    }
  }

  for (const id of moduleIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }

  return cycles;
}

export function analyzeDependencyGraph(
  modules: GraphModuleInput[],
  rawInternalEdges: GraphEdgeInput[],
): GraphAnalysisResult {
  const moduleById = new Map<string, GraphModuleInput>();
  const outgoingAdj = new Map<string, Set<string>>();
  const incomingAdj = new Map<string, Set<string>>();

  for (const mod of modules) {
    moduleById.set(mod.fileId, mod);
    outgoingAdj.set(mod.fileId, new Set());
    incomingAdj.set(mod.fileId, new Set());
  }

  const edges: DependencyGraphEdge[] = [];
  for (const edge of rawInternalEdges) {
    if (!moduleById.has(edge.sourceFileId) || !moduleById.has(edge.targetFileId)) {
      continue;
    }
    outgoingAdj.get(edge.sourceFileId)!.add(edge.targetFileId);
    incomingAdj.get(edge.targetFileId)!.add(edge.sourceFileId);
    edges.push({
      id: edge.id,
      sourceFileId: edge.sourceFileId,
      targetFileId: edge.targetFileId,
      sourcePath: edge.sourcePath,
      targetPath: edge.targetPath,
      rawSpecifier: edge.rawSpecifier,
      importedNames: edge.importedNames,
      dependencyType: edge.dependencyType,
    });
  }

  const orderedIds = [...moduleById.keys()].sort((a, b) =>
    moduleById.get(a)!.relativePath.localeCompare(moduleById.get(b)!.relativePath),
  );

  const sccCycles = detectStronglyConnectedCycles(orderedIds, outgoingAdj);
  const cycleMemberIds = new Set<string>();

  const cycles: CircularDependencyCycle[] = sccCycles
    .map((componentIds, idx) => {
      const files = componentIds
        .map((fileId) => {
          cycleMemberIds.add(fileId);
          const mod = moduleById.get(fileId)!;
          return {
            fileId: mod.fileId,
            relativePath: mod.relativePath,
            language: mod.language,
          };
        })
        .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

      return {
        id: `cycle-${idx + 1}`,
        length: files.length,
        files,
      };
    })
    .sort((a, b) => b.length - a.length);

  let orphanFileCount = 0;
  const nodes: DependencyGraphNode[] = [];
  const degreeStats: ModuleDegreeStat[] = [];

  for (const id of orderedIds) {
    const mod = moduleById.get(id)!;
    const outgoingCount = outgoingAdj.get(id)!.size;
    const incomingCount = incomingAdj.get(id)!.size;

    if (outgoingCount === 0 && incomingCount === 0) {
      orphanFileCount += 1;
    }

    nodes.push({
      fileId: mod.fileId,
      relativePath: mod.relativePath,
      language: mod.language,
      symbolCount: mod.symbolCount,
      incomingCount,
      outgoingCount,
      inCycle: cycleMemberIds.has(id),
    });

    degreeStats.push({
      fileId: mod.fileId,
      relativePath: mod.relativePath,
      language: mod.language,
      incomingCount,
      outgoingCount,
    });
  }

  const topOutgoingFiles = [...degreeStats]
    .filter((d) => d.outgoingCount > 0)
    .sort(
      (a, b) => b.outgoingCount - a.outgoingCount || a.relativePath.localeCompare(b.relativePath),
    )
    .slice(0, 10);

  const topIncomingFiles = [...degreeStats]
    .filter((d) => d.incomingCount > 0)
    .sort(
      (a, b) => b.incomingCount - a.incomingCount || a.relativePath.localeCompare(b.relativePath),
    )
    .slice(0, 10);

  return {
    totalModules: modules.length,
    internalEdgeCount: edges.length,
    orphanFileCount,
    cycleCount: cycles.length,
    cycles,
    nodes,
    edges,
    topOutgoingFiles,
    topIncomingFiles,
  };
}

function bfsReachable(
  startId: string,
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
  moduleById: ReadonlyMap<string, GraphModuleInput>,
): FileImpactNode[] {
  const visited = new Set<string>([startId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];
  const results: FileImpactNode[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = adjacency.get(current.id);
    if (!neighbors) continue;

    for (const neighborId of neighbors) {
      if (visited.has(neighborId)) continue;
      visited.add(neighborId);
      const nextDepth = current.depth + 1;
      const mod = moduleById.get(neighborId);
      if (mod) {
        results.push({
          fileId: mod.fileId,
          relativePath: mod.relativePath,
          language: mod.language,
          depth: nextDepth,
        });
      }
      queue.push({ id: neighborId, depth: nextDepth });
    }
  }

  return results.sort((a, b) => a.depth - b.depth || a.relativePath.localeCompare(b.relativePath));
}

export function computeFileImpactFromGraph(
  modules: GraphModuleInput[],
  rawInternalEdges: GraphEdgeInput[],
  targetFileId: string,
): {
  directDependents: FileImpactNode[];
  transitiveDependents: FileImpactNode[];
  directDependencies: FileImpactNode[];
  transitiveDependencies: FileImpactNode[];
} {
  const moduleById = new Map<string, GraphModuleInput>();
  const outgoingAdj = new Map<string, Set<string>>();
  const incomingAdj = new Map<string, Set<string>>();

  for (const mod of modules) {
    moduleById.set(mod.fileId, mod);
    outgoingAdj.set(mod.fileId, new Set());
    incomingAdj.set(mod.fileId, new Set());
  }

  for (const edge of rawInternalEdges) {
    if (!moduleById.has(edge.sourceFileId) || !moduleById.has(edge.targetFileId)) continue;
    outgoingAdj.get(edge.sourceFileId)!.add(edge.targetFileId);
    incomingAdj.get(edge.targetFileId)!.add(edge.sourceFileId);
  }

  const transitiveDependents = bfsReachable(targetFileId, incomingAdj, moduleById);
  const directDependents = transitiveDependents.filter((node) => node.depth === 1);

  const transitiveDependencies = bfsReachable(targetFileId, outgoingAdj, moduleById);
  const directDependencies = transitiveDependencies.filter((node) => node.depth === 1);

  return {
    directDependents,
    transitiveDependents,
    directDependencies,
    transitiveDependencies,
  };
}
