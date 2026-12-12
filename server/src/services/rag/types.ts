import type { ChunkType, SymbolKind } from "@reposentinel/shared";

export interface GeneratedCodeChunkDraft {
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
  chunkText: string;
}

export interface EmbeddingProviderStatus {
  provider: string;
  modelName: string;
  dimensions: number;
  cacheDir: string;
  initialized: boolean;
  loading: boolean;
  lastError: string | null;
}

export interface EmbeddingProvider {
  embedTexts(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
  ensureReady(): Promise<void>;
  getStatus(): EmbeddingProviderStatus;
}

export interface QdrantChunkPayload {
  repositoryId: string;
  fileId: string;
  symbolId: string | null;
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
  chunkText: string;
}

export interface VectorSearchHit {
  qdrantPointId: string;
  score: number;
  payload: QdrantChunkPayload;
}

export interface VectorStoreHealthStatus {
  reachable: boolean;
  collectionExists: boolean;
  vectorDimensions: number | null;
  pointCount: number;
  error: string | null;
}

export interface VectorStorePort {
  checkHealth(collectionName: string, expectedDimensions: number): Promise<VectorStoreHealthStatus>;
  ensureCollection(collectionName: string, expectedDimensions: number): Promise<void>;
  upsertPoints(
    collectionName: string,
    expectedDimensions: number,
    points: Array<{ id: string; vector: number[]; payload: QdrantChunkPayload }>,
  ): Promise<void>;
  deletePointsByIds(collectionName: string, pointIds: string[]): Promise<void>;
  deleteRepositoryPoints(collectionName: string, repositoryId: string): Promise<void>;
  searchRepository(params: {
    collectionName: string;
    repositoryId: string;
    queryVector: number[];
    limit: number;
    scoreThreshold?: number;
    language?: string;
  }): Promise<VectorSearchHit[]>;
}
