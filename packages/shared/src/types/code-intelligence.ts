import type { PaginationMeta } from "./repository.js";

export type CodeIntelligenceStatus =
  | "PENDING"
  | "DISCOVERING_FILES"
  | "PARSING"
  | "RESOLVING_DEPENDENCIES"
  | "BUILDING_GRAPH"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export type SymbolKind =
  | "FUNCTION"
  | "ARROW_FUNCTION"
  | "CLASS"
  | "METHOD"
  | "CONSTRUCTOR"
  | "INTERFACE"
  | "TYPE_ALIAS"
  | "ENUM"
  | "VARIABLE"
  | "EXPORT"
  | "IMPORT";

export type DependencyResolutionStatus =
  "INTERNAL_RESOLVED" | "EXTERNAL_PACKAGE" | "UNRESOLVED" | "UNSUPPORTED";

export type DependencyType =
  "STATIC_IMPORT" | "DYNAMIC_IMPORT" | "RE_EXPORT" | "PYTHON_IMPORT" | "PYTHON_FROM_IMPORT";

export interface CodeIntelligenceRunSummary {
  id: string;
  repositoryId: string;
  status: CodeIntelligenceStatus;
  parserVersion: string;
  filesScanned: number;
  filesParsed: number;
  filesSkipped: number;
  parseErrorCount: number;
  symbolCount: number;
  dependencyCount: number;
  internalDependencyCount: number;
  externalDependencyCount: number;
  unresolvedDependencyCount: number;
  cycleCount: number;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleDegreeStat {
  fileId: string;
  relativePath: string;
  language: string;
  incomingCount: number;
  outgoingCount: number;
}

export interface CodeIntelligenceLanguageStat {
  language: string;
  parsedFiles: number;
  symbolCount: number;
}

export interface CodeIntelligenceSummary {
  repositoryId: string;
  hasAnalysis: boolean;
  latestRun: CodeIntelligenceRunSummary | null;
  totalModules: number;
  internalEdgeCount: number;
  externalImportCount: number;
  unresolvedImportCount: number;
  unsupportedImportCount: number;
  orphanFileCount: number;
  languageBreakdown: CodeIntelligenceLanguageStat[];
  topOutgoingFiles: ModuleDegreeStat[];
  topIncomingFiles: ModuleDegreeStat[];
}

export interface CodeSymbolItem {
  id: string;
  repositoryId: string;
  fileId: string;
  relativePath: string;
  name: string;
  kind: SymbolKind;
  language: string;
  qualifiedName: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  parentSymbolId: string | null;
  parentSymbolName: string | null;
  exported: boolean;
  isDefaultExport: boolean;
  signature: string | null;
  identityHash: string;
}

export interface PaginatedCodeSymbols {
  items: CodeSymbolItem[];
  pagination: PaginationMeta;
}

export interface CodeDependencyItem {
  id: string;
  repositoryId: string;
  sourceFileId: string;
  targetFileId: string | null;
  sourcePath: string;
  targetPath: string | null;
  rawSpecifier: string;
  importedNames: string[];
  dependencyType: DependencyType;
  resolutionStatus: DependencyResolutionStatus;
  startLine: number;
  startColumn: number;
}

export interface PaginatedCodeDependencies {
  items: CodeDependencyItem[];
  pagination: PaginationMeta;
}

export interface DependencyGraphNode {
  fileId: string;
  relativePath: string;
  language: string;
  symbolCount: number;
  incomingCount: number;
  outgoingCount: number;
  inCycle: boolean;
}

export interface DependencyGraphEdge {
  id: string;
  sourceFileId: string;
  targetFileId: string;
  sourcePath: string;
  targetPath: string;
  rawSpecifier: string;
  importedNames: string[];
  dependencyType: DependencyType;
}

export interface DependencyGraphData {
  repositoryId: string;
  totalNodes: number;
  totalEdges: number;
  truncated: boolean;
  nodes: DependencyGraphNode[];
  edges: DependencyGraphEdge[];
}

export interface CircularDependencyCycle {
  id: string;
  length: number;
  files: Array<{
    fileId: string;
    relativePath: string;
    language: string;
  }>;
}

export interface CircularDependenciesPayload {
  repositoryId: string;
  cycleCount: number;
  cycles: CircularDependencyCycle[];
}

export interface FileImpactNode {
  fileId: string;
  relativePath: string;
  language: string;
  depth: number;
}

export interface FileImpactPayload {
  repositoryId: string;
  targetFile: {
    fileId: string;
    relativePath: string;
    language: string;
  };
  direction: "SOURCE_TO_IMPORTED_MODULE";
  directDependents: FileImpactNode[];
  transitiveDependents: FileImpactNode[];
  directDependencies: FileImpactNode[];
  transitiveDependencies: FileImpactNode[];
}

export interface FileCodeIntelligencePayload {
  repositoryId: string;
  file: {
    id: string;
    relativePath: string;
    language: string;
    sizeBytes: number;
    lineCount: number | null;
  };
  symbols: CodeSymbolItem[];
  dependencies: CodeDependencyItem[];
  directDependents: FileImpactNode[];
}
