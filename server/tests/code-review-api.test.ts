import fs from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/index.js";
import {
  closeCodeIntelligenceQueue,
  getCodeIntelligenceQueue,
} from "../src/queues/code-intelligence.queue.js";
import { closeCodeReviewQueue, getCodeReviewQueue } from "../src/queues/code-review.queue.js";
import {
  closeRepositoryIngestionQueue,
  getRepositoryIngestionQueue,
} from "../src/queues/repository-ingestion.queue.js";
import * as aiModule from "../src/services/ai/index.js";
import {
  AiGenerationService,
  GeminiProvider,
  OllamaProvider,
  type GeminiSdkClient,
} from "../src/services/ai/index.js";
import { resolveRepositoryStorageDir } from "../src/services/repository-ingestion/storage.service.js";
import { createCodeIntelligenceWorker } from "../src/workers/code-intelligence.worker.js";
import { createCodeReviewWorker } from "../src/workers/code-review.worker.js";
import { createRepositoryIngestionWorker } from "../src/workers/repository-ingestion.worker.js";
import { buildTestZipBuffer } from "./helpers/zip-builder.js";

async function registerAndCookies(app: ReturnType<typeof createApp>, email: string, name: string) {
  const res = await request(app).post("/api/v1/auth/register").send({
    name,
    email,
    password: "StrongPassword123",
  });
  expect(res.status).toBe(201);
  const rawSetCookie = res.headers["set-cookie"];
  return Array.isArray(rawSetCookie) ? rawSetCookie : [rawSetCookie!];
}

async function waitForCodeIntel(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
) {
  for (let i = 0; i < 150; i++) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-intelligence/status`)
      .set("Cookie", cookies);
    if (["COMPLETED", "PARTIAL", "FAILED"].includes(res.body.data.latestRun?.status)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for code intelligence");
}

async function waitForCodeReview(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
  reviewId: string,
) {
  for (let i = 0; i < 150; i++) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-reviews/${reviewId}`)
      .set("Cookie", cookies);
    const status = res.body.data?.review?.status;
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(status)) {
      return res.body.data;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Timed out waiting for code review completion");
}

function createScriptedReviewAiService(): AiGenerationService {
  const gemini = new GeminiProvider({
    apiKey: "AIzaSyCodeReviewApiIntegrationKey123456",
    modelName: "gemini-3.5-flash-lite",
    clientFactory: () =>
      ({
        models: {
          generateContent: async ({
            contents,
          }: {
            contents: Array<{ parts: Array<{ text: string }> }>;
          }) => {
            const promptText = contents
              .map((c) => c.parts.map((p) => p.text).join("\n"))
              .join("\n");

            if (promptText.includes("Objective:")) {
              return {
                text: JSON.stringify({
                  startLine: 1,
                  endLine: 3,
                  proposedReplacement: [
                    "export function verifyToken(token: string): boolean {",
                    "  return typeof token === 'string' && token.trim().length > 10;",
                    "}",
                  ].join("\n"),
                  explanation:
                    "Enforce minimum trimmed length and type guard on token verification.",
                }),
              } as never;
            }

            if (promptText.includes('path="src/auth.ts"')) {
              return {
                text: JSON.stringify({
                  batchSummary: "Found one validation improvement in src/auth.ts.",
                  findings: [
                    {
                      relativePath: "src/auth.ts",
                      startLine: 1,
                      endLine: 3,
                      category: "SECURITY",
                      severity: "HIGH",
                      confidence: 0.92,
                      title: "Weak token length validation in verifyToken",
                      explanation: "verifyToken only checks truthiness, accepting trivial values.",
                      whyItMatters: "Short or whitespace-only tokens could bypass checks.",
                      recommendedFix: "Require non-empty trimmed length above threshold.",
                      symbolName: "verifyToken",
                      evidenceExcerpt: "export function verifyToken(token: string): boolean",
                    },
                  ],
                  recommendations: [
                    {
                      relativePath: "src/auth.ts",
                      startLine: 1,
                      endLine: 3,
                      title: "Extract explicit token format parser",
                      problemDescription: "Token parsing and verification share inline guards.",
                      expectedBenefit: "Cleaner unit testing and stricter typing.",
                      proposedSolution: "Introduce a dedicated parseBearerToken helper.",
                      estimatedComplexity: "LOW",
                      riskLevel: "LOW",
                      affectedFiles: ["src/auth.ts"],
                      affectedSymbols: ["verifyToken"],
                      evidenceExcerpt: "export function verifyToken(token: string): boolean",
                    },
                  ],
                }),
              } as never;
            }

            return {
              text: JSON.stringify({
                batchSummary: "No defects detected in this batch.",
                findings: [],
                recommendations: [],
              }),
            } as never;
          },
          get: async () => ({ name: "models/gemini-3.5-flash-lite" }),
        },
      }) as unknown as GeminiSdkClient,
  });

  return new AiGenerationService({
    providers: {
      gemini,
      ollama: new OllamaProvider({ enabled: false }),
    },
  });
}

describe("Part 9 API Integration: Code Review, Safe Patches & Change Impact Analysis", () => {
  const app = createApp();
  const scriptedAi = createScriptedReviewAiService();
  let ingestionWorker: ReturnType<typeof createRepositoryIngestionWorker>;
  let codeIntelWorker: ReturnType<typeof createCodeIntelligenceWorker>;
  let codeReviewWorker: ReturnType<typeof createCodeReviewWorker>;
  let ownerCookies: string[] = [];
  let otherCookies: string[] = [];
  let repoId = "";

  beforeAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: ["cr-owner@example.com", "cr-other@example.com"] } },
    });

    getRepositoryIngestionQueue();
    getCodeIntelligenceQueue();
    getCodeReviewQueue();

    ingestionWorker = createRepositoryIngestionWorker({ concurrency: 1 });
    codeIntelWorker = createCodeIntelligenceWorker({ concurrency: 1 });
    codeReviewWorker = createCodeReviewWorker({
      concurrency: 1,
      processorDeps: { aiService: scriptedAi },
    });

    await Promise.all([
      ingestionWorker.worker.waitUntilReady(),
      codeIntelWorker.worker.waitUntilReady(),
      codeReviewWorker.worker.waitUntilReady(),
    ]);

    ownerCookies = await registerAndCookies(app, "cr-owner@example.com", "CR Owner");
    otherCookies = await registerAndCookies(app, "cr-other@example.com", "CR Other");

    const zipBuffer = buildTestZipBuffer([
      {
        name: "src/auth.ts",
        content: [
          "export function verifyToken(token: string): boolean {",
          "  return Boolean(token);",
          "}",
        ].join("\n"),
      },
      {
        name: "src/a.ts",
        content: [
          "import { bHelper } from './b';",
          "import { verifyToken } from './auth';",
          "export function aEntry(t: string) { return verifyToken(t) ? bHelper() : 0; }",
        ].join("\n"),
      },
      {
        name: "src/b.ts",
        content: [
          "import { aEntry } from './a';",
          "export function bHelper() { return typeof aEntry === 'function' ? 1 : 0; }",
        ].join("\n"),
      },
      {
        name: "tests/auth.test.ts",
        content: [
          "import { verifyToken } from '../src/auth';",
          "export function checkAuth() { return verifyToken('secret123'); }",
        ].join("\n"),
      },
    ]);

    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", ownerCookies)
      .field("name", "code-review-api-repo")
      .attach("archive", zipBuffer, "code-review-api-repo.zip");
    expect(uploadRes.status).toBe(202);
    repoId = uploadRes.body.data.repository.id;

    for (let i = 0; i < 120; i++) {
      const st = await request(app)
        .get(`/api/v1/repositories/${repoId}/status`)
        .set("Cookie", ownerCookies);
      if (st.body.data.status === "COMPLETED") break;
      await new Promise((r) => setTimeout(r, 100));
    }

    await waitForCodeIntel(app, ownerCookies, repoId);
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    if (repoId) {
      await request(app).delete(`/api/v1/repositories/${repoId}`).set("Cookie", ownerCookies);
    }
    await prisma.user.deleteMany({
      where: { email: { in: ["cr-owner@example.com", "cr-other@example.com"] } },
    });
    await ingestionWorker?.close();
    await codeIntelWorker?.close();
    await codeReviewWorker?.close();
    await closeRepositoryIngestionQueue();
    await closeCodeIntelligenceQueue();
    await closeCodeReviewQueue();
    await disconnectDatabase();
  });

  it("enforces auth, runs code review + triage + safe patches + impact analysis + cascade delete", async () => {
    // 1. Unauthenticated requests rejected
    const unauthRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/code-reviews`)
      .send({ scope: "REPOSITORY" });
    expect(unauthRes.status).toBe(401);

    // Locate files and symbol for scoped tests and impact analysis
    const filesRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/files?limit=50`)
      .set("Cookie", ownerCookies);
    expect(filesRes.status).toBe(200);
    const authFile = filesRes.body.data.items.find(
      (f: { relativePath: string }) => f.relativePath === "src/auth.ts",
    );
    const cycleFile = filesRes.body.data.items.find(
      (f: { relativePath: string }) => f.relativePath === "src/a.ts",
    );
    expect(authFile).toBeTruthy();
    expect(cycleFile).toBeTruthy();

    const symbolsRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/symbols?filePath=src/auth.ts`)
      .set("Cookie", ownerCookies);
    expect(symbolsRes.status).toBe(200);
    const verifySymbol = symbolsRes.body.data.items.find(
      (s: { name: string }) => s.name === "verifyToken",
    );
    expect(verifySymbol).toBeTruthy();

    // 2. Change Impact Analysis on src/auth.ts and src/a.ts (cycle)
    const authImpactRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/impact-analysis`)
      .set("Cookie", ownerCookies)
      .send({ fileId: authFile.id, symbolId: verifySymbol.id });
    expect(authImpactRes.status).toBe(200);
    const impactData = authImpactRes.body.data;
    expect(impactData.targetSymbol?.name).toBe("verifyToken");
    expect(impactData.directDependents.length).toBeGreaterThanOrEqual(2);
    expect(
      impactData.relevantTestFiles.some(
        (t: { relativePath: string }) => t.relativePath === "tests/auth.test.ts",
      ),
    ).toBe(true);
    expect(impactData.impactRisk.score).toBeGreaterThan(0);
    expect(impactData.impactRisk.disclaimer.toLowerCase()).toContain("estimated change risk");

    const cycleImpactRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/impact-analysis`)
      .set("Cookie", ownerCookies)
      .send({ fileId: cycleFile.id });
    expect(cycleImpactRes.status).toBe(200);
    expect(cycleImpactRes.body.data.cyclesInvolvingTarget.length).toBeGreaterThanOrEqual(1);

    // 3. Create full REPOSITORY code review -> COMPLETED
    const startRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/code-reviews`)
      .set("Cookie", ownerCookies)
      .send({ scope: "REPOSITORY" });
    expect(startRes.status).toBe(202);
    const reviewId1: string = startRes.body.data.review.id;

    const detail = await waitForCodeReview(app, ownerCookies, repoId, reviewId1);
    expect(detail.review.status).toBe("COMPLETED");
    expect(detail.review.findingsCount).toBe(1);
    expect(detail.review.recommendationsCount).toBe(1);
    expect(detail.findings[0].relativePath).toBe("src/auth.ts");
    const findingId: string = detail.findings[0].id;

    // 4. Filter findings and update status
    const filteredRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-reviews/${reviewId1}/findings?severity=HIGH`)
      .set("Cookie", ownerCookies);
    expect(filteredRes.status).toBe(200);
    expect(filteredRes.body.data.items).toHaveLength(1);

    const statusPatchRes = await request(app)
      .patch(
        `/api/v1/repositories/${repoId}/code-reviews/${reviewId1}/findings/${findingId}/status`,
      )
      .set("Cookie", ownerCookies)
      .send({ status: "ACCEPTED" });
    expect(statusPatchRes.status).toBe(200);
    expect(statusPatchRes.body.data.finding.status).toBe("ACCEPTED");

    // 5. Generate safe proposed patch (must NEVER modify file on disk)
    vi.spyOn(aiModule, "getSharedAiGenerationService").mockReturnValue(scriptedAi);

    const authFileDiskPath = path.join(resolveRepositoryStorageDir(repoId), "src/auth.ts");
    const diskBeforePatch = await fs.readFile(authFileDiskPath, "utf8");

    const genPatchRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/code-reviews/${reviewId1}/patches`)
      .set("Cookie", ownerCookies)
      .send({ findingId });
    expect(genPatchRes.status).toBe(201);
    const patch = genPatchRes.body.data.patch;
    expect(patch.applied).toBe(false);
    expect(patch.validationStatus).toBe("VALID");
    expect(patch.syntaxChecked).toBe(true);
    expect(patch.syntaxValid).toBe(true);
    expect(patch.unifiedDiff).toContain("--- a/src/auth.ts");
    expect(await fs.readFile(authFileDiskPath, "utf8")).toBe(diskBeforePatch);

    // 6. Validate patch endpoint
    const revalidateRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/patches/${patch.id}/validate`)
      .set("Cookie", ownerCookies);
    expect(revalidateRes.status).toBe(200);
    expect(revalidateRes.body.data.patch.validationStatus).toBe("VALID");

    // 7. Modifying disk source makes GET /patches/:patchId detect STALE
    await fs.writeFile(authFileDiskPath, `${diskBeforePatch}\n// changed on disk\n`, "utf8");
    const staleGetRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/patches/${patch.id}`)
      .set("Cookie", ownerCookies);
    expect(staleGetRes.status).toBe(200);
    expect(staleGetRes.body.data.patch.validationStatus).toBe("STALE");

    // 8. Start a FILE review and verify historical review #1 is preserved + list works
    const startFileRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/code-reviews`)
      .set("Cookie", ownerCookies)
      .send({ scope: "FILE", targetFileId: authFile.id });
    expect(startFileRes.status).toBe(202);
    const reviewId2: string = startFileRes.body.data.review.id;
    await waitForCodeReview(app, ownerCookies, repoId, reviewId2);

    const historyRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-reviews`)
      .set("Cookie", ownerCookies);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.items.length).toBeGreaterThanOrEqual(2);

    // 9. Cross-owner IDOR checks return 404
    const idorReviewRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/code-reviews/${reviewId1}`)
      .set("Cookie", otherCookies);
    expect(idorReviewRes.status).toBe(404);

    const idorPatchRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/patches/${patch.id}`)
      .set("Cookie", otherCookies);
    expect(idorPatchRes.status).toBe(404);

    const idorImpactRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/impact-analysis`)
      .set("Cookie", otherCookies)
      .send({ fileId: authFile.id });
    expect(idorImpactRes.status).toBe(404);

    // 10. Cancel a queued review directly in DB
    const ownerRow = await prisma.user.findUniqueOrThrow({
      where: { email: "cr-owner@example.com" },
    });
    const queuedReview = await prisma.codeReview.create({
      data: {
        repositoryId: repoId,
        ownerId: ownerRow.id,
        scope: "REPOSITORY",
        status: "QUEUED",
      },
    });
    const cancelRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/code-reviews/${queuedReview.id}/cancel`)
      .set("Cookie", ownerCookies);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.review.status).toBe("CANCELLED");

    // 11. Deleting repository cascades all code review entities
    const delRes = await request(app)
      .delete(`/api/v1/repositories/${repoId}`)
      .set("Cookie", ownerCookies);
    expect(delRes.status).toBe(200);
    repoId = "";

    expect(await prisma.codeReview.count({ where: { id: { in: [reviewId1, reviewId2] } } })).toBe(
      0,
    );
    expect(await prisma.reviewFinding.count({ where: { reviewId: reviewId1 } })).toBe(0);
    expect(await prisma.proposedPatch.count({ where: { id: patch.id } })).toBe(0);
  }, 60_000);
});
