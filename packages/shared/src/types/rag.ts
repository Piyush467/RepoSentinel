import type { SymbolKind } from "./code-intelligence.js";
import type { PaginationMeta } from "./repository.js";

export type ChunkType =
  | "FUNCTION"
  | "METHOD"
  | "CLASS"
  | "INTERFACE"
  | "TYPE_ALIAS"
  | "ENUM"
  | "MODULE_DECLARATION"
  | "FILE_SECTION";

export type ChunkIndexStatus = "PENDING" | "INDEXED" | "FAILED";

export type IndexingRunStatus =
  | "PENDING"
  | "CHUNKING"
  | "EMBEDDING"
  | "UPSERTING_VECTORS"
  | "CLEANING_STALE"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export type RetrievalMethod = "HYBRID" | "SEMANTIC" | "LEXICAL";

export interface CodeChunkItem {
  id: string;
  repositoryId: string;
  fileId: string;
  symbolId: string | null;
  qdrantPointId: string;
  relativePath: string;
  language: string;
  symbolName: string | null;
  qualifiedName: string | null;
  symbolKind: SymbolKind | null;
  parentSymbolName: string | null;
  exported: boolean;
  chunkType: ChunkType;
  startLine: number;
  endLine: number;
  contentHash: string;
  tokenEstimate: number;
  indexingStatus: ChunkIndexStatus;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedCodeChunks {
  items: CodeChunkItem[];
  pagination: PaginationMeta;
}

export interface EmbeddingIndexSummary {
  id: string;
  repositoryId: string;
  provider: string;
  modelName: string;
  dimensions: number;
  collectionName: string;
  status: IndexingRunStatus;
  indexedChunkCount: number;
  failedChunkCount: number;
  lastIndexedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IndexingRunSummary {
  id: string;
  repositoryId: string;
  bullJobId: string | null;
  status: IndexingRunStatus;
  progress: number;
  currentStage: string | null;
  totalFiles: number;
  processedFiles: number;
  totalChunks: number;
  embeddedChunks: number;
  skippedUnchangedChunks: number;
  removedStaleChunks: number;
  failedChunks: number;
  durationMs: number | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepositoryIndexingOverviewPayload {
  repositoryId: string;
  hasIndex: boolean;
  embeddingIndex: EmbeddingIndexSummary | null;
  latestRun: IndexingRunSummary | null;
  recentRuns: IndexingRunSummary[];
}

export interface RagSearchResultItem {
  chunkId: string;
  fileId: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName: string | null;
  qualifiedName: string | null;
  symbolKind: SymbolKind | null;
  language: string;
  chunkType: ChunkType;
  snippet: string;
  retrievalMethod: RetrievalMethod;
  semanticScore: number | null;
  lexicalScore: number | null;
  combinedScore: number;
  contentHash: string;
}

export interface RepositorySearchPayload {
  repositoryId: string;
  query: string;
  topK: number;
  minScore: number;
  semanticAvailable: boolean;
  semanticError: string | null;
  results: RagSearchResultItem[];
  totalResults: number;
}

export interface RagIndexingHealthPayload {
  repositoryId: string;
  embeddingProvider: string;
  embeddingModel: string;
  embeddingDimensions: number;
  collectionName: string;
  embeddingModelReady: boolean;
  embeddingModelError: string | null;
  qdrantReachable: boolean;
  qdrantCollectionExists: boolean;
  qdrantVectorDimensions: number | null;
  qdrantPointCount: number;
  qdrantError: string | null;
}
