import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../src/config/env.js";
import {
  LocalTransformersEmbeddingProvider,
  QdrantVectorStoreService,
  VectorDimensionMismatchError,
  type QdrantChunkPayload,
} from "../src/services/rag/index.js";

describe("Real Local Embeddings (Xenova/all-MiniLM-L6-v2) & Local Qdrant Integration", () => {
  const collectionName = "reposentinel_live_vitest_chunks";
  const vectorStore = new QdrantVectorStoreService(env.QDRANT_URL);
  const embedder = new LocalTransformersEmbeddingProvider({
    dimensions: 384,
    batchSize: 4,
  });

  beforeAll(async () => {
    await embedder.ensureReady();
    await vectorStore.deleteRepositoryPoints(collectionName, "repo-alpha").catch(() => undefined);
    await vectorStore.deleteRepositoryPoints(collectionName, "repo-beta").catch(() => undefined);
  });

  afterAll(async () => {
    await vectorStore.deleteRepositoryPoints(collectionName, "repo-alpha").catch(() => undefined);
    await vectorStore.deleteRepositoryPoints(collectionName, "repo-beta").catch(() => undefined);
  });

  it("initializes MiniLM-L6-v2 on CPU, upserts normalized 384-d vectors into Qdrant, isolates repositories, validates dimensions, and cleans up", async () => {
    const startMs = Date.now();
    const texts = [
      "// File: src/auth/jwt.ts:10-28 (TypeScript)\nexport function verifyAccessToken(token: string) { return jwt.verify(token, secret); }",
      "// File: src/db/invoice.ts:5-22 (TypeScript)\nexport function calculateMonthlyTax(amount: number) { return amount * 0.18; }",
    ];

    const vectors = await embedder.embedTexts(texts);
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(384);
    expect(Math.hypot(...vectors[0]!)).toBeCloseTo(1.0, 4);

    await vectorStore.ensureCollection(collectionName, 384);

    // Dimension mismatch must reject cleanly instead of deleting collection
    await expect(vectorStore.ensureCollection(collectionName, 768)).rejects.toBeInstanceOf(
      VectorDimensionMismatchError,
    );

    const payloadA: QdrantChunkPayload = {
      repositoryId: "repo-alpha",
      fileId: "file-a",
      symbolId: null,
      relativePath: "src/auth/jwt.ts",
      language: "TypeScript",
      symbolName: "verifyAccessToken",
      qualifiedName: "verifyAccessToken",
      symbolKind: "FUNCTION",
      parentSymbolName: null,
      exported: true,
      chunkType: "FUNCTION",
      startLine: 10,
      endLine: 28,
      contentHash: "hash-jwt",
      chunkText: texts[0]!,
    };

    const payloadB: QdrantChunkPayload = {
      repositoryId: "repo-beta",
      fileId: "file-b",
      symbolId: null,
      relativePath: "src/db/invoice.ts",
      language: "TypeScript",
      symbolName: "calculateMonthlyTax",
      qualifiedName: "calculateMonthlyTax",
      symbolKind: "FUNCTION",
      parentSymbolName: null,
      exported: true,
      chunkType: "FUNCTION",
      startLine: 5,
      endLine: 22,
      contentHash: "hash-tax",
      chunkText: texts[1]!,
    };

    await vectorStore.upsertPoints(collectionName, 384, [
      { id: "11111111-1111-4111-8111-111111111111", vector: vectors[0]!, payload: payloadA },
      { id: "22222222-2222-4222-8222-222222222222", vector: vectors[1]!, payload: payloadB },
    ]);

    const queryVec = await embedder.embedQuery("how does JWT access token verification work?");
    const hitsAlpha = await vectorStore.searchRepository({
      collectionName,
      repositoryId: "repo-alpha",
      queryVector: queryVec,
      limit: 5,
    });
    expect(hitsAlpha).toHaveLength(1);
    expect(hitsAlpha[0]?.payload.relativePath).toBe("src/auth/jwt.ts");
    expect(hitsAlpha[0]?.payload.startLine).toBe(10);
    expect(hitsAlpha[0]?.payload.endLine).toBe(28);
    expect(hitsAlpha[0]?.score).toBeGreaterThan(0.2);

    // Repository isolation: searching repo-alpha must never return repo-beta
    expect(hitsAlpha.some((h) => h.payload.repositoryId === "repo-beta")).toBe(false);

    // Cleanup removes repo-alpha vectors completely
    await vectorStore.deleteRepositoryPoints(collectionName, "repo-alpha");
    const afterDelete = await vectorStore.searchRepository({
      collectionName,
      repositoryId: "repo-alpha",
      queryVector: queryVec,
      limit: 5,
    });
    expect(afterDelete).toHaveLength(0);

    const health = await vectorStore.checkHealth(collectionName, 384);
    expect(health.reachable).toBe(true);
    expect(health.vectorDimensions).toBe(384);
    expect(Date.now() - startMs).toBeLessThan(30_000);
  });
});
