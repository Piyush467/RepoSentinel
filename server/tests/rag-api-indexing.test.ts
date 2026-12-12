import fs from "node:fs/promises";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, env, prisma } from "../src/config/index.js";
import {
  closeCodeIntelligenceQueue,
  getCodeIntelligenceQueue,
} from "../src/queues/code-intelligence.queue.js";
import { closeRagIndexingQueue, getRagIndexingQueue } from "../src/queues/rag-indexing.queue.js";
import {
  closeRepositoryIngestionQueue,
  getRepositoryIngestionQueue,
} from "../src/queues/repository-ingestion.queue.js";
import {
  l2NormalizeVector,
  processRagIndexingJob,
  type EmbeddingProvider,
  type QdrantChunkPayload,
  type VectorSearchHit,
  type VectorStorePort,
} from "../src/services/rag/index.js";
import { resolveRepositoryStorageDir } from "../src/services/repository-ingestion/index.js";
import { createCodeIntelligenceWorker } from "../src/workers/code-intelligence.worker.js";
import { createRagIndexingWorker } from "../src/workers/rag-indexing.worker.js";
import { createRepositoryIngestionWorker } from "../src/workers/repository-ingestion.worker.js";
import { buildTestZipBuffer } from "./helpers/zip-builder.js";

class MockDeterministicEmbedder implements EmbeddingProvider {
  public embedCalls = 0;

  private vectorize(text: string): number[] {
    const vec = new Array<number>(384).fill(0);
    for (let i = 0; i < text.length; i++) {
      vec[i % 384] = (vec[i % 384] ?? 0) + text.charCodeAt(i);
    }
    return l2NormalizeVector(vec);
  }

  public async embedTexts(texts: string[]): Promise<number[][]> {
    this.embedCalls += texts.length;
    return texts.map((t) => this.vectorize(t));
  }

  public async embedQuery(text: string): Promise<number[]> {
    return this.vectorize(text);
  }

  public async ensureReady(): Promise<void> {}

  public getStatus() {
    return {
      provider: "local",
      modelName: "Xenova/all-MiniLM-L6-v2",
      dimensions: 384,
      cacheDir: env.EMBEDDING_CACHE_DIR,
      initialized: true,
      loading: false,
      lastError: null,
    };
  }
}

class InMemoryVectorStore implements VectorStorePort {
  public points = new Map<string, { vector: number[]; payload: QdrantChunkPayload }>();
  public outageMode = false;

  public async checkHealth(collectionName: string, expectedDimensions: number) {
    return {
      reachable: !this.outageMode,
      collectionExists: true,
      vectorDimensions: expectedDimensions,
      pointCount: this.points.size,
      error: this.outageMode ? "Mock Qdrant outage" : null,
    };
  }

  public async ensureCollection(_name: string, _dims: number): Promise<void> {
    if (this.outageMode) throw new Error("Qdrant unreachable");
  }

  public async upsertPoints(
    _collectionName: string,
    expectedDimensions: number,
    points: Array<{ id: string; vector: number[]; payload: QdrantChunkPayload }>,
  ): Promise<void> {
    if (this.outageMode) throw new Error("Qdrant write failure");
    for (const pt of points) {
      if (pt.vector.length !== expectedDimensions) {
        throw new Error("Dimension mismatch");
      }
      this.points.set(pt.id, { vector: pt.vector, payload: pt.payload });
    }
  }

  public async deletePointsByIds(_collectionName: string, pointIds: string[]): Promise<void> {
    for (const id of pointIds) this.points.delete(id);
  }

  public async deleteRepositoryPoints(
    _collectionName: string,
    repositoryId: string,
  ): Promise<void> {
    for (const [id, entry] of this.points.entries()) {
      if (entry.payload.repositoryId === repositoryId) {
        this.points.delete(id);
      }
    }
  }

  public async searchRepository(params: {
    collectionName: string;
    repositoryId: string;
    queryVector: number[];
    limit: number;
    scoreThreshold?: number;
    language?: string;
  }): Promise<VectorSearchHit[]> {
    if (this.outageMode) throw new Error("Qdrant outage");
    const hits: VectorSearchHit[] = [];
    for (const [id, entry] of this.points.entries()) {
      if (entry.payload.repositoryId !== params.repositoryId) continue;
      if (params.language && entry.payload.language !== params.language) continue;
      let dot = 0;
      for (let i = 0; i < params.queryVector.length; i++) {
        dot += (params.queryVector[i] ?? 0) * (entry.vector[i] ?? 0);
      }
      if (params.scoreThreshold !== undefined && dot < params.scoreThreshold) continue;
      hits.push({ qdrantPointId: id, score: dot, payload: entry.payload });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, params.limit);
  }
}

async function registerUserAndGetCookies(
  app: ReturnType<typeof createApp>,
  email: string,
  name: string,
): Promise<string[]> {
  const res = await request(app).post("/api/v1/auth/register").send({
    name,
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  const rawSetCookie = res.headers["set-cookie"];
  return Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie!];
}

async function waitForCodeIntelDone(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-intelligence/status`)
      .set("Cookie", cookies);
    if (
      res.status === 200 &&
      res.body.data.latestRun &&
      ["COMPLETED", "PARTIAL", "FAILED"].includes(res.body.data.latestRun.status)
    ) {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for code intelligence on ${repoId}`);
}

async function waitForIndexingFinished(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/indexing`)
      .set("Cookie", cookies);
    if (
      res.status === 200 &&
      res.body.data.latestRun &&
      ["COMPLETED", "PARTIAL", "FAILED"].includes(res.body.data.latestRun.status)
    ) {
      return res.body.data;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for RAG indexing on ${repoId}`);
}

describe("RAG Indexing API, Incremental Diff, Stale Cleanup & Ownership Integration", () => {
  const app = createApp();
  const mockEmbedder = new MockDeterministicEmbedder();
  const mockVectorStore = new InMemoryVectorStore();
  let ingestionWorker: ReturnType<typeof createRepositoryIngestionWorker>;
  let ciWorker: ReturnType<typeof createCodeIntelligenceWorker>;
  let ragWorker: ReturnType<typeof createRagIndexingWorker>;

  beforeAll(async () => {
    await getRagIndexingQueue()
      .obliterate({ force: true })
      .catch(() => undefined);
    ingestionWorker = createRepositoryIngestionWorker({ concurrency: 1 });
    ciWorker = createCodeIntelligenceWorker({ concurrency: 1 });
    ragWorker = createRagIndexingWorker({
      concurrency: 1,
      processorDeps: {
        embeddingProvider: mockEmbedder,
        vectorStore: mockVectorStore,
        batchSize: 4,
      },
    });
    await ingestionWorker.worker.waitUntilReady();
    await ciWorker.worker.waitUntilReady();
    await ragWorker.worker.waitUntilReady();
  });

  afterAll(async () => {
    await ragWorker.close();
    await ciWorker.close();
    await ingestionWorker.close();
    await closeRagIndexingQueue();
    await closeCodeIntelligenceQueue();
    await closeRepositoryIngestionQueue();
    await prisma.codeChunk.deleteMany();
    await prisma.embeddingIndex.deleteMany();
    await prisma.indexingRun.deleteMany();
    await prisma.codeDependency.deleteMany();
    await prisma.codeSymbol.deleteMany();
    await prisma.codeIntelligenceRun.deleteMany();
    await prisma.repositoryFile.deleteMany();
    await prisma.repositoryIngestionJob.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
    await fs.rm(env.REPOSITORY_STORAGE_PATH, { recursive: true, force: true });
    await disconnectDatabase();
  });

  beforeEach(async () => {
    mockEmbedder.embedCalls = 0;
    mockVectorStore.points.clear();
    mockVectorStore.outageMode = false;
    await getRagIndexingQueue().obliterate({ force: true });
    await getCodeIntelligenceQueue().obliterate({ force: true });
    await getRepositoryIngestionQueue().obliterate({ force: true });
    await prisma.codeChunk.deleteMany();
    await prisma.embeddingIndex.deleteMany();
    await prisma.indexingRun.deleteMany();
    await prisma.codeDependency.deleteMany();
    await prisma.codeSymbol.deleteMany();
    await prisma.codeIntelligenceRun.deleteMany();
    await prisma.repositoryFile.deleteMany();
    await prisma.repositoryIngestionJob.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  it("indexes AST chunks, skips unchanged chunks on re-index, cleans stale vectors, enforces IDOR, and serves chunks & search", async () => {
    const ownerCookies = await registerUserAndGetCookies(app, "rag-owner@example.com", "RAG Owner");
    const otherCookies = await registerUserAndGetCookies(app, "rag-other@example.com", "RAG Other");

    const syntheticAws = ["AKIA", "ZZZZYYYY12345678"].join("");
    const zipBuffer = buildTestZipBuffer([
      {
        name: ".env",
        content: `SECRET_KEY=${syntheticAws}\n`,
      },
      {
        name: "src/billing.ts",
        content: `
export function calculateInvoiceTotal(subtotal: number, taxRate: number): number {
  return Math.round(subtotal * (1 + taxRate) * 100) / 100;
}
`,
      },
      {
        name: "src/auth.ts",
        content: `
export function verifyPasswordHash(input: string): boolean {
  return input.length >= 8;
}
`,
      },
    ]);

    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", ownerCookies)
      .field("name", "RAG Fixture Repo")
      .attach("archive", zipBuffer, "rag-fixture.zip");
    expect(uploadRes.status).toBe(202);
    const repoId = uploadRes.body.data.repository.id as string;

    await waitForCodeIntelDone(app, ownerCookies, repoId);

    // 1. Trigger initial indexing
    const idxTrigger = await request(app)
      .post(`/api/v1/repositories/${repoId}/indexing`)
      .set("Cookie", ownerCookies);
    expect(idxTrigger.status).toBe(202);

    const overview = await waitForIndexingFinished(app, ownerCookies, repoId);
    expect(overview.latestRun.status).toBe("COMPLETED");
    expect(overview.latestRun.embeddedChunks).toBe(2);
    expect(overview.latestRun.skippedUnchangedChunks).toBe(0);
    expect(overview.embeddingIndex.indexedChunkCount).toBe(2);
    expect(mockVectorStore.points.size).toBe(2);

    // .env file must never appear in indexed chunks or vectors
    const chunkListRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/chunks?page=1&limit=20`)
      .set("Cookie", ownerCookies);
    expect(chunkListRes.status).toBe(200);
    expect(JSON.stringify(chunkListRes.body)).not.toContain(syntheticAws);
    expect(
      chunkListRes.body.data.items.some((c: { relativePath: string }) => c.relativePath === ".env"),
    ).toBe(false);

    // 2. Second indexing run with unchanged files skips all chunks cleanly (0 embed calls)
    const embedCallsBefore = mockEmbedder.embedCalls;
    const secondTrigger = await request(app)
      .post(`/api/v1/repositories/${repoId}/indexing`)
      .set("Cookie", ownerCookies);
    expect(secondTrigger.status).toBe(202);
    const secondOverview = await waitForIndexingFinished(app, ownerCookies, repoId);
    expect(secondOverview.latestRun.embeddedChunks).toBe(0);
    expect(secondOverview.latestRun.skippedUnchangedChunks).toBe(2);
    expect(mockEmbedder.embedCalls).toBe(embedCallsBefore);

    // 3. Remove `src/auth.ts` symbol/file content and re-index -> stale vector & DB chunk are cleaned up!
    await fs.rm(resolveRepositoryStorageDir(repoId) + "/src/auth.ts", { force: true });

    const staleRun = await prisma.indexingRun.create({
      data: { repositoryId: repoId, status: "PENDING" },
    });
    await processRagIndexingJob(
      { repositoryId: repoId, runId: staleRun.id },
      { embeddingProvider: mockEmbedder, vectorStore: mockVectorStore },
    );
    const updatedStaleRun = await prisma.indexingRun.findUniqueOrThrow({
      where: { id: staleRun.id },
    });
    expect(updatedStaleRun.status).toBe("PARTIAL");
    expect(updatedStaleRun.removedStaleChunks).toBe(1);
    expect(mockVectorStore.points.size).toBe(1);

    // 4. Deleting repository cleans up DB chunks, runs, and index metadata
    // 4a. Check Auth, IDOR & validation checks first
    expect(
      (await request(app).post(`/api/v1/repositories/${repoId}/search`).send({ query: "invoice" }))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/repositories/${repoId}/search`)
          .set("Cookie", otherCookies)
          .send({ query: "invoice" })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/repositories/${repoId}/search`)
          .set("Cookie", ownerCookies)
          .send({ query: "" })
      ).status,
    ).toBe(400);

    // 5. Lexical search + health check
    const searchRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/search`)
      .set("Cookie", ownerCookies)
      .send({ query: "calculateInvoiceTotal", topK: 5 });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.results[0]?.relativePath).toBe("src/billing.ts");

    const healthRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/indexing/health`)
      .set("Cookie", ownerCookies);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.data.qdrantReachable).toBe(true);

    const delRes = await request(app)
      .delete(`/api/v1/repositories/${repoId}`)
      .set("Cookie", ownerCookies);
    expect(delRes.status).toBe(200);
    expect(await prisma.codeChunk.count({ where: { repositoryId: repoId } })).toBe(0);
    expect(await prisma.embeddingIndex.count({ where: { repositoryId: repoId } })).toBe(0);
    expect(await prisma.indexingRun.count({ where: { repositoryId: repoId } })).toBe(0);
  });
});
