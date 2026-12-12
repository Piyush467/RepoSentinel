import { z } from "zod";
import { symbolKindSchema } from "./code-intelligence.schema.js";
import { paginationMetaSchema } from "./repository.schema.js";

export const chunkTypeSchema = z.enum([
  "FUNCTION",
  "METHOD",
  "CLASS",
  "INTERFACE",
  "TYPE_ALIAS",
  "ENUM",
  "MODULE_DECLARATION",
  "FILE_SECTION",
]);

export const chunkIndexStatusSchema = z.enum(["PENDING", "INDEXED", "FAILED"]);

export const indexingRunStatusSchema = z.enum([
  "PENDING",
  "CHUNKING",
  "EMBEDDING",
  "UPSERTING_VECTORS",
  "CLEANING_STALE",
  "COMPLETED",
  "PARTIAL",
  "FAILED",
]);

export const retrievalMethodSchema = z.enum(["HYBRID", "SEMANTIC", "LEXICAL"]);

export const codeChunkItemSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  fileId: z.string(),
  symbolId: z.string().nullable(),
  qdrantPointId: z.string(),
  relativePath: z.string(),
  language: z.string(),
  symbolName: z.string().nullable(),
  qualifiedName: z.string().nullable(),
  symbolKind: symbolKindSchema.nullable(),
  parentSymbolName: z.string().nullable(),
  exported: z.boolean(),
  chunkType: chunkTypeSchema,
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  contentHash: z.string(),
  tokenEstimate: z.number().int().nonnegative(),
  indexingStatus: chunkIndexStatusSchema,
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const embeddingIndexSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  provider: z.string(),
  modelName: z.string(),
  dimensions: z.number().int().positive(),
  collectionName: z.string(),
  status: indexingRunStatusSchema,
  indexedChunkCount: z.number().int().nonnegative(),
  failedChunkCount: z.number().int().nonnegative(),
  lastIndexedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const indexingRunSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  bullJobId: z.string().nullable(),
  status: indexingRunStatusSchema,
  progress: z.number().int().min(0).max(100),
  currentStage: z.string().nullable(),
  totalFiles: z.number().int().nonnegative(),
  processedFiles: z.number().int().nonnegative(),
  totalChunks: z.number().int().nonnegative(),
  embeddedChunks: z.number().int().nonnegative(),
  skippedUnchangedChunks: z.number().int().nonnegative(),
  removedStaleChunks: z.number().int().nonnegative(),
  failedChunks: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ragSearchRequestSchema = z.object({
  query: z.string().trim().min(1, "Search query is required").max(500),
  topK: z.coerce.number().int().min(1).max(30).default(10),
  language: z.string().trim().max(50).optional(),
  minScore: z.coerce.number().min(0).max(1).optional(),
});

export const chunksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  language: z.string().trim().max(50).optional(),
  chunkType: chunkTypeSchema.optional(),
  indexingStatus: chunkIndexStatusSchema.optional(),
  search: z.string().trim().max(150).optional(),
});

export const ragSearchResultItemSchema = z.object({
  chunkId: z.string(),
  fileId: z.string(),
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  symbolName: z.string().nullable(),
  qualifiedName: z.string().nullable(),
  symbolKind: symbolKindSchema.nullable(),
  language: z.string(),
  chunkType: chunkTypeSchema,
  snippet: z.string(),
  retrievalMethod: retrievalMethodSchema,
  semanticScore: z.number().nullable(),
  lexicalScore: z.number().nullable(),
  combinedScore: z.number(),
  contentHash: z.string(),
});

export const triggerIndexingResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    run: indexingRunSummarySchema,
  }),
  timestamp: z.string(),
});

export const indexingOverviewResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    hasIndex: z.boolean(),
    embeddingIndex: embeddingIndexSummarySchema.nullable(),
    latestRun: indexingRunSummarySchema.nullable(),
    recentRuns: z.array(indexingRunSummarySchema),
  }),
  timestamp: z.string(),
});

export const repositorySearchResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    query: z.string(),
    topK: z.number().int().positive(),
    minScore: z.number(),
    semanticAvailable: z.boolean(),
    semanticError: z.string().nullable(),
    results: z.array(ragSearchResultItemSchema),
    totalResults: z.number().int().nonnegative(),
  }),
  timestamp: z.string(),
});

export const chunksListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(codeChunkItemSchema),
    pagination: paginationMetaSchema,
  }),
  timestamp: z.string(),
});

export const ragHealthResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositoryId: z.string(),
    embeddingProvider: z.string(),
    embeddingModel: z.string(),
    embeddingDimensions: z.number().int().positive(),
    collectionName: z.string(),
    embeddingModelReady: z.boolean(),
    embeddingModelError: z.string().nullable(),
    qdrantReachable: z.boolean(),
    qdrantCollectionExists: z.boolean(),
    qdrantVectorDimensions: z.number().int().nullable(),
    qdrantPointCount: z.number().int().nonnegative(),
    qdrantError: z.string().nullable(),
  }),
  timestamp: z.string(),
});

export type RagSearchRequestInput = z.infer<typeof ragSearchRequestSchema>;
export type ChunksQuery = z.infer<typeof chunksQuerySchema>;
