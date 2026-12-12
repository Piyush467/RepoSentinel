import { QdrantClient } from "@qdrant/js-client-rest";
import { env } from "../../../config/env.js";
import type {
  QdrantChunkPayload,
  VectorSearchHit,
  VectorStoreHealthStatus,
  VectorStorePort,
} from "../types.js";

export class VectorDimensionMismatchError extends Error {
  constructor(collectionName: string, expected: number, actual: number | null) {
    super(
      `Qdrant collection '${collectionName}' vector dimension (${actual ?? "unknown"}) does not match configured EMBEDDING_DIMENSIONS (${expected}). Refusing to drop existing collection automatically.`,
    );
    this.name = "VectorDimensionMismatchError";
  }
}

function extractVectorSize(vectorsConfig: unknown): number | null {
  if (!vectorsConfig || typeof vectorsConfig !== "object") return null;
  const record = vectorsConfig as Record<string, unknown>;
  if (typeof record.size === "number") {
    return record.size;
  }
  return null;
}

export class QdrantVectorStoreService implements VectorStorePort {
  private readonly client: QdrantClient;
  private readonly verifiedCollections = new Set<string>();

  constructor(url = env.QDRANT_URL) {
    this.client = new QdrantClient({ url });
  }

  public async checkHealth(
    collectionName: string,
    expectedDimensions: number,
  ): Promise<VectorStoreHealthStatus> {
    try {
      const collections = await this.client.getCollections();
      const exists = collections.collections.some((c) => c.name === collectionName);

      if (!exists) {
        return {
          reachable: true,
          collectionExists: false,
          vectorDimensions: null,
          pointCount: 0,
          error: null,
        };
      }

      const info = await this.client.getCollection(collectionName);
      const actualSize = extractVectorSize(info.config?.params?.vectors);
      const mismatchError =
        actualSize !== null && actualSize !== expectedDimensions
          ? `Dimension mismatch: collection has ${actualSize}, expected ${expectedDimensions}`
          : null;

      return {
        reachable: true,
        collectionExists: true,
        vectorDimensions: actualSize,
        pointCount: info.points_count ?? 0,
        error: mismatchError,
      };
    } catch (error) {
      return {
        reachable: false,
        collectionExists: false,
        vectorDimensions: null,
        pointCount: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  public async ensureCollection(collectionName: string, expectedDimensions: number): Promise<void> {
    const cacheKey = `${collectionName}:${expectedDimensions}`;
    if (this.verifiedCollections.has(cacheKey)) {
      return;
    }

    const { collections } = await this.client.getCollections();
    const exists = collections.some((c) => c.name === collectionName);

    if (!exists) {
      await this.client.createCollection(collectionName, {
        vectors: {
          size: expectedDimensions,
          distance: "Cosine",
        },
      });
    } else {
      const info = await this.client.getCollection(collectionName);
      const actualSize = extractVectorSize(info.config?.params?.vectors);
      if (actualSize !== expectedDimensions) {
        throw new VectorDimensionMismatchError(collectionName, expectedDimensions, actualSize);
      }
    }

    // Ensure indexed keyword fields for fast repository/language filtering
    await this.client
      .createPayloadIndex(collectionName, {
        field_name: "repositoryId",
        field_schema: "keyword",
        wait: true,
      })
      .catch(() => undefined);

    await this.client
      .createPayloadIndex(collectionName, {
        field_name: "language",
        field_schema: "keyword",
        wait: true,
      })
      .catch(() => undefined);

    this.verifiedCollections.add(cacheKey);
  }

  public async upsertPoints(
    collectionName: string,
    expectedDimensions: number,
    points: Array<{ id: string; vector: number[]; payload: QdrantChunkPayload }>,
  ): Promise<void> {
    if (points.length === 0) return;

    for (const pt of points) {
      if (pt.vector.length !== expectedDimensions) {
        throw new VectorDimensionMismatchError(
          collectionName,
          expectedDimensions,
          pt.vector.length,
        );
      }
    }

    await this.ensureCollection(collectionName, expectedDimensions);

    await this.client.upsert(collectionName, {
      wait: true,
      points: points.map((pt) => ({
        id: pt.id,
        vector: pt.vector,
        payload: pt.payload as unknown as Record<string, unknown>,
      })),
    });
  }

  public async deletePointsByIds(collectionName: string, pointIds: string[]): Promise<void> {
    if (pointIds.length === 0) return;

    const { collections } = await this.client.getCollections();
    if (!collections.some((c) => c.name === collectionName)) return;

    for (let i = 0; i < pointIds.length; i += 200) {
      const slice = pointIds.slice(i, i + 200);
      await this.client.delete(collectionName, {
        wait: true,
        points: slice,
      });
    }
  }

  public async deleteRepositoryPoints(collectionName: string, repositoryId: string): Promise<void> {
    const { collections } = await this.client.getCollections();
    if (!collections.some((c) => c.name === collectionName)) return;

    await this.client.delete(collectionName, {
      wait: true,
      filter: {
        must: [{ key: "repositoryId", match: { value: repositoryId } }],
      },
    });
  }

  public async searchRepository(params: {
    collectionName: string;
    repositoryId: string;
    queryVector: number[];
    limit: number;
    scoreThreshold?: number;
    language?: string;
  }): Promise<VectorSearchHit[]> {
    const { collections } = await this.client.getCollections();
    const exists = collections.some((c) => c.name === params.collectionName);
    if (!exists) return [];

    const info = await this.client.getCollection(params.collectionName);
    const actualSize = extractVectorSize(info.config?.params?.vectors);
    if (actualSize !== params.queryVector.length) {
      throw new VectorDimensionMismatchError(
        params.collectionName,
        params.queryVector.length,
        actualSize,
      );
    }

    const mustFilters: Array<{ key: string; match: { value: string } }> = [
      { key: "repositoryId", match: { value: params.repositoryId } },
    ];
    if (params.language) {
      mustFilters.push({ key: "language", match: { value: params.language } });
    }

    const response = await this.client.query(params.collectionName, {
      query: params.queryVector,
      limit: params.limit,
      score_threshold: params.scoreThreshold,
      with_payload: true,
      filter: { must: mustFilters },
    });

    return response.points
      .filter((hit) => Boolean(hit.payload && typeof hit.payload === "object"))
      .map((hit) => ({
        qdrantPointId: String(hit.id),
        score: hit.score,
        payload: hit.payload as unknown as QdrantChunkPayload,
      }));
  }
}

let sharedVectorStore: VectorStorePort | null = null;

export function getSharedVectorStore(): VectorStorePort {
  if (!sharedVectorStore) {
    sharedVectorStore = new QdrantVectorStoreService();
  }
  return sharedVectorStore;
}
