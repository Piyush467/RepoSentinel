import { z } from "zod";
import { paginationMetaSchema } from "./repository.schema.js";

export const codeIntelligenceStatusSchema = z.enum([
  "PENDING",
  "DISCOVERING_FILES",
  "PARSING",
  "RESOLVING_DEPENDENCIES",
  "BUILDING_GRAPH",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
]);

export const symbolKindSchema = z.enum([
  "FUNCTION",
  "ARROW_FUNCTION",
  "CLASS",
  "METHOD",
  "CONSTRUCTOR",
  "INTERFACE",
  "TYPE_ALIAS",
  "ENUM",
  "VARIABLE",
  "EXPORT",
  "IMPORT",
]);

export const dependencyResolutionStatusSchema = z.enum([
  "INTERNAL_RESOLVED",
  "EXTERNAL_PACKAGE",
  "UNRESOLVED",
  "UNSUPPORTED",
]);

export const dependencyTypeSchema = z.enum([
  "STATIC_IMPORT",
  "DYNAMIC_IMPORT",
  "RE_EXPORT",
  "PYTHON_IMPORT",
  "PYTHON_FROM_IMPORT",
]);

export const codeSymbolsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  language: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(40).optional(),
  ),
  kind: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    symbolKindSchema.optional(),
  ),
  exportedOnly: z.preprocess((value) => {
    if (value === "true" || value === true) return true;
    if (value === "false" || value === false) return false;
    return undefined;
  }, z.boolean().optional()),
  filePath: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(300).optional(),
  ),
  search: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(120).optional(),
  ),
});

export const codeDependenciesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  resolutionStatus: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    dependencyResolutionStatusSchema.optional(),
  ),
  dependencyType: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    dependencyTypeSchema.optional(),
  ),
  sourcePath: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(300).optional(),
  ),
  search: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(120).optional(),
  ),
});

export const dependencyGraphQuerySchema = z.object({
  maxNodes: z.coerce.number().int().min(10).max(250).default(120),
});

export const codeIntelligenceRunSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  status: codeIntelligenceStatusSchema,
  parserVersion: z.string(),
  filesScanned: z.number().int().nonnegative(),
  filesParsed: z.number().int().nonnegative(),
  filesSkipped: z.number().int().nonnegative(),
  parseErrorCount: z.number().int().nonnegative(),
  symbolCount: z.number().int().nonnegative(),
  dependencyCount: z.number().int().nonnegative(),
  internalDependencyCount: z.number().int().nonnegative(),
  externalDependencyCount: z.number().int().nonnegative(),
  unresolvedDependencyCount: z.number().int().nonnegative(),
  cycleCount: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const moduleDegreeStatSchema = z.object({
  fileId: z.string(),
  relativePath: z.string(),
  language: z.string(),
  incomingCount: z.number().int().nonnegative(),
  outgoingCount: z.number().int().nonnegative(),
});

export const codeIntelligenceSummarySchema = z.object({
  repositoryId: z.string(),
  hasAnalysis: z.boolean(),
  latestRun: codeIntelligenceRunSummarySchema.nullable(),
  totalModules: z.number().int().nonnegative(),
  internalEdgeCount: z.number().int().nonnegative(),
  externalImportCount: z.number().int().nonnegative(),
  unresolvedImportCount: z.number().int().nonnegative(),
  unsupportedImportCount: z.number().int().nonnegative(),
  orphanFileCount: z.number().int().nonnegative(),
  languageBreakdown: z.array(
    z.object({
      language: z.string(),
      parsedFiles: z.number().int().nonnegative(),
      symbolCount: z.number().int().nonnegative(),
    }),
  ),
  topOutgoingFiles: z.array(moduleDegreeStatSchema),
  topIncomingFiles: z.array(moduleDegreeStatSchema),
});

export const codeSymbolItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  fileId: z.string(),
  relativePath: z.string(),
  name: z.string(),
  kind: symbolKindSchema,
  language: z.string(),
  qualifiedName: z.string(),
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
  endLine: z.number().int().positive(),
  endColumn: z.number().int().positive(),
  parentSymbolId: z.string().nullable(),
  parentSymbolName: z.string().nullable(),
  exported: z.boolean(),
  isDefaultExport: z.boolean(),
  signature: z.string().nullable(),
  identityHash: z.string(),
});

export const codeDependencyItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  sourceFileId: z.string(),
  targetFileId: z.string().nullable(),
  sourcePath: z.string(),
  targetPath: z.string().nullable(),
  rawSpecifier: z.string(),
  importedNames: z.array(z.string()),
  dependencyType: dependencyTypeSchema,
  resolutionStatus: dependencyResolutionStatusSchema,
  startLine: z.number().int().positive(),
  startColumn: z.number().int().positive(),
});

export const dependencyGraphNodeSchema = z.object({
  fileId: z.string(),
  relativePath: z.string(),
  language: z.string(),
  symbolCount: z.number().int().nonnegative(),
  incomingCount: z.number().int().nonnegative(),
  outgoingCount: z.number().int().nonnegative(),
  inCycle: z.boolean(),
});

export const dependencyGraphEdgeSchema = z.object({
  id: z.string(),
  sourceFileId: z.string(),
  targetFileId: z.string(),
  sourcePath: z.string(),
  targetPath: z.string(),
  rawSpecifier: z.string(),
  importedNames: z.array(z.string()),
  dependencyType: dependencyTypeSchema,
});

export const dependencyGraphDataSchema = z.object({
  repositoryId: z.string(),
  totalNodes: z.number().int().nonnegative(),
  totalEdges: z.number().int().nonnegative(),
  truncated: z.boolean(),
  nodes: z.array(dependencyGraphNodeSchema),
  edges: z.array(dependencyGraphEdgeSchema),
});

export const circularDependencyCycleSchema = z.object({
  id: z.string(),
  length: z.number().int().positive(),
  files: z.array(
    z.object({
      fileId: z.string(),
      relativePath: z.string(),
      language: z.string(),
    }),
  ),
});

export const fileImpactNodeSchema = z.object({
  fileId: z.string(),
  relativePath: z.string(),
  language: z.string(),
  depth: z.number().int().positive(),
});

export const codeIntelligenceSummaryResponseSchema = z.object({
  status: z.literal("success"),
  data: codeIntelligenceSummarySchema,
  timestamp: z.string(),
});

export const codeIntelligenceStatusResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    latestRun: codeIntelligenceRunSummarySchema.nullable(),
  }),
  timestamp: z.string(),
});

export const triggerCodeIntelligenceResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    run: codeIntelligenceRunSummarySchema,
  }),
  timestamp: z.string(),
});

export const codeSymbolsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(codeSymbolItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const codeSymbolDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    symbol: codeSymbolItemSchema,
  }),
  timestamp: z.string(),
});

export const fileCodeIntelligenceResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    file: z.object({
      id: z.string(),
      relativePath: z.string(),
      language: z.string(),
      sizeBytes: z.number().int().nonnegative(),
      lineCount: z.number().int().nullable(),
    }),
    symbols: z.array(codeSymbolItemSchema),
    dependencies: z.array(codeDependencyItemSchema),
    directDependents: z.array(fileImpactNodeSchema),
  }),
  timestamp: z.string(),
});

export const codeDependenciesResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(codeDependencyItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const dependencyGraphResponseSchema = z.object({
  status: z.literal("success"),
  data: dependencyGraphDataSchema,
  timestamp: z.string(),
});

export const circularDependenciesResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    cycleCount: z.number().int().nonnegative(),
    cycles: z.array(circularDependencyCycleSchema),
  }),
  timestamp: z.string(),
});

export const fileImpactResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    targetFile: z.object({
      fileId: z.string(),
      relativePath: z.string(),
      language: z.string(),
    }),
    direction: z.literal("SOURCE_TO_IMPORTED_MODULE"),
    directDependents: z.array(fileImpactNodeSchema),
    transitiveDependents: z.array(fileImpactNodeSchema),
    directDependencies: z.array(fileImpactNodeSchema),
    transitiveDependencies: z.array(fileImpactNodeSchema),
  }),
  timestamp: z.string(),
});

export type CodeSymbolsQuery = z.infer<typeof codeSymbolsQuerySchema>;
export type CodeDependenciesQuery = z.infer<typeof codeDependenciesQuerySchema>;
export type DependencyGraphQuery = z.infer<typeof dependencyGraphQuerySchema>;
