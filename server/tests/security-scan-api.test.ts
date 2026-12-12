import fs from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, env, prisma } from "../src/config/index.js";
import {
  closeCodeIntelligenceQueue,
  getCodeIntelligenceQueue,
} from "../src/queues/code-intelligence.queue.js";
import {
  closeRepositoryIngestionQueue,
  getRepositoryIngestionQueue,
} from "../src/queues/repository-ingestion.queue.js";
import {
  closeSecurityAnalysisQueue,
  getSecurityAnalysisQueue,
} from "../src/queues/security-analysis.queue.js";
import {
  clearOsvCache,
  type ExecFileFn,
  type OsvFetchFn,
} from "../src/services/security-analysis/index.js";
import { createCodeIntelligenceWorker } from "../src/workers/code-intelligence.worker.js";
import { createRepositoryIngestionWorker } from "../src/workers/repository-ingestion.worker.js";
import { createSecurityAnalysisWorker } from "../src/workers/security-analysis.worker.js";
import { buildTestZipBuffer } from "./helpers/zip-builder.js";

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

async function waitForRepositoryCompleted(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/status`)
      .set("Cookie", cookies);
    if (res.status === 200 && res.body.data.status === "COMPLETED") {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ingestion on ${repoId}`);
}

async function waitForScanFinished(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repoId: string,
  scanId: string,
) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const res = await request(app)
      .get(`/api/v1/repositories/${repoId}/scans/${scanId}`)
      .set("Cookie", cookies);
    if (
      res.status === 200 &&
      ["COMPLETED", "PARTIAL", "FAILED"].includes(res.body.data.scan.status)
    ) {
      return res.body.data.scan;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for scan ${scanId}`);
}

describe("Security Analysis & Quality API, Ownership & Worker Integration", () => {
  const app = createApp();
  let ingestionWorker: ReturnType<typeof createRepositoryIngestionWorker>;
  let ciWorker: ReturnType<typeof createCodeIntelligenceWorker>;
  let secWorker: ReturnType<typeof createSecurityAnalysisWorker>;
  let scannerMode: "healthy" | "partial-semgrep-missing-osv-429" = "healthy";

  const mockExecFile: ExecFileFn = async (_bin, args) => {
    if (scannerMode === "partial-semgrep-missing-osv-429") {
      throw Object.assign(new Error("spawn semgrep ENOENT"), { code: "ENOENT" });
    }
    if (args.includes("--version")) {
      return { stdout: "1.90.0\n", stderr: "" };
    }
    const targetDir = args[args.length - 1]!;
    return {
      stdout: JSON.stringify({
        results: [
          {
            check_id: "reposentinel.js.code-injection.eval",
            path: path.join(targetDir, "src/unsafe.ts"),
            start: { line: 4, col: 10 },
            end: { line: 4, col: 22 },
            extra: {
              message: "Dynamic code evaluation via eval() can introduce code injection.",
              severity: "ERROR",
              lines: "return eval(expr);",
              metadata: { confidence: "HIGH", remediation: "Replace eval with safe parser." },
            },
          },
        ],
        errors: [],
      }),
      stderr: "",
    };
  };

  const mockOsvFetch: OsvFetchFn = async (url) => {
    if (scannerMode === "partial-semgrep-missing-osv-429") {
      return new Response("rate limit", { status: 429 });
    }
    if (url.endsWith("/querybatch")) {
      return new Response(
        JSON.stringify({
          results: [{ vulns: [{ id: "GHSA-35jh-r3h4-6jhm" }] }],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        id: "GHSA-35jh-r3h4-6jhm",
        summary: "Prototype pollution / command injection in lodash",
        database_specific: { severity: "CRITICAL" },
        affected: [
          {
            package: { name: "lodash", ecosystem: "npm" },
            ranges: [{ events: [{ fixed: "4.17.21" }] }],
          },
        ],
        references: [{ url: "https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm" }],
      }),
      { status: 200 },
    );
  };

  beforeAll(async () => {
    await getSecurityAnalysisQueue()
      .obliterate({ force: true })
      .catch(() => undefined);
    ingestionWorker = createRepositoryIngestionWorker({ concurrency: 1 });
    ciWorker = createCodeIntelligenceWorker({ concurrency: 1 });
    secWorker = createSecurityAnalysisWorker({
      concurrency: 1,
      processorDeps: {
        execFileImpl: mockExecFile,
        fetchImpl: mockOsvFetch,
        useOsvCache: false,
      },
    });
    await ingestionWorker.worker.waitUntilReady();
    await ciWorker.worker.waitUntilReady();
    await secWorker.worker.waitUntilReady();
  });

  afterAll(async () => {
    await secWorker.close();
    await ciWorker.close();
    await ingestionWorker.close();
    await closeSecurityAnalysisQueue();
    await closeCodeIntelligenceQueue();
    await closeRepositoryIngestionQueue();
    await prisma.fileQualityMetric.deleteMany();
    await prisma.scanFinding.deleteMany();
    await prisma.repositoryScan.deleteMany();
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
    scannerMode = "healthy";
    clearOsvCache();
    await getSecurityAnalysisQueue().obliterate({ force: true });
    await getCodeIntelligenceQueue().obliterate({ force: true });
    await getRepositoryIngestionQueue().obliterate({ force: true });
    await prisma.fileQualityMetric.deleteMany();
    await prisma.scanFinding.deleteMany();
    await prisma.repositoryScan.deleteMany();
    await prisma.codeDependency.deleteMany();
    await prisma.codeSymbol.deleteMany();
    await prisma.codeIntelligenceRun.deleteMany();
    await prisma.repositoryFile.deleteMany();
    await prisma.repositoryIngestionJob.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  it("runs full security + quality scan, masks secrets in API responses, supports filtering/triage/deduplication, and enforces ownership", async () => {
    const ownerCookies = await registerUserAndGetCookies(app, "sec-owner@example.com", "Sec Owner");
    const otherCookies = await registerUserAndGetCookies(app, "sec-other@example.com", "Sec Other");

    const rawPat = ["ghp_", "9x8y7z6w5v4u3t2s1r0q9p8o7n6m5l4k3j2i"].join("");

    const fixtureZip = buildTestZipBuffer([
      {
        name: "package-lock.json",
        content: JSON.stringify({
          lockfileVersion: 3,
          packages: {
            "node_modules/lodash": { version: "4.17.20" },
          },
        }),
      },
      {
        name: "src/unsafe.ts",
        content: `
export const syntheticToken = "${rawPat}";
export function runExpr(expr: string) {
  return eval(expr);
}
export function deeplyNested(a: number, b: number, c: number, d: number, e: number, f: number) {
  if (a > 0) {
    if (b > 0) {
      if (c > 0) {
        if (d > 0) {
          if (e > 0) {
            return f;
          }
        }
      }
    }
  }
  return 0;
}
`,
      },
    ]);

    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", ownerCookies)
      .field("name", "Vulnerable App")
      .attach("archive", fixtureZip, "vulnerable-app.zip");
    expect(uploadRes.status).toBe(202);
    const repoId = uploadRes.body.data.repository.id as string;

    await waitForRepositoryCompleted(app, ownerCookies, repoId);

    // 1. Trigger scan
    const triggerRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/scans`)
      .set("Cookie", ownerCookies);
    expect(triggerRes.status).toBe(202);
    const scanId = triggerRes.body.data.scan.id as string;

    const finishedScan = await waitForScanFinished(app, ownerCookies, repoId, scanId);
    expect(finishedScan.status).toBe("COMPLETED");
    expect(finishedScan.semgrepStatus).toBe("COMPLETED");
    expect(finishedScan.secretsStatus).toBe("COMPLETED");
    expect(finishedScan.osvStatus).toBe("COMPLETED");
    expect(finishedScan.qualityStatus).toBe("COMPLETED");
    expect(finishedScan.securityCount).toBe(1);
    expect(finishedScan.secretCount).toBe(1);
    expect(finishedScan.vulnerabilityCount).toBe(1);
    expect(finishedScan.qualityCount).toBeGreaterThanOrEqual(2);
    expect(finishedScan.dependenciesScanned).toBe(1);

    // 2. Unauthenticated & cross-user ownership checks (IDOR)
    expect((await request(app).post(`/api/v1/repositories/${repoId}/scans`)).status).toBe(401);
    expect(
      (
        await request(app)
          .get(`/api/v1/repositories/${repoId}/findings`)
          .set("Cookie", otherCookies)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/repositories/${repoId}/security/summary`)
          .set("Cookie", otherCookies)
      ).status,
    ).toBe(404);

    // 3. Findings listing, filtering & raw secret masking verification
    const findingsRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/findings?page=1&limit=20`)
      .set("Cookie", ownerCookies);
    expect(findingsRes.status).toBe(200);
    expect(JSON.stringify(findingsRes.body)).not.toContain(rawPat);

    const secretFindingsRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/findings?category=SECRET`)
      .set("Cookie", ownerCookies);
    expect(secretFindingsRes.status).toBe(200);
    expect(secretFindingsRes.body.data.items).toHaveLength(1);
    const secretFinding = secretFindingsRes.body.data.items[0];
    expect(secretFinding.maskedEvidence).not.toContain(rawPat);
    expect(secretFinding.maskedEvidence).toContain("****");

    // 4. Finding detail & status triage update
    const detailRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/findings/${secretFinding.id}`)
      .set("Cookie", ownerCookies);
    expect(detailRes.status).toBe(200);

    const patchRes = await request(app)
      .patch(`/api/v1/repositories/${repoId}/findings/${secretFinding.id}/status`)
      .set("Cookie", ownerCookies)
      .send({ status: "CONFIRMED" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.finding.status).toBe("CONFIRMED");

    // 5. Re-scan must deduplicate by fingerprint & preserve CONFIRMED status
    const rescanRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/scans`)
      .set("Cookie", ownerCookies);
    expect(rescanRes.status).toBe(202);
    const secondScan = await waitForScanFinished(
      app,
      ownerCookies,
      repoId,
      rescanRes.body.data.scan.id,
    );
    expect(secondScan.status).toBe("COMPLETED");

    const afterSecretRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/findings?category=SECRET`)
      .set("Cookie", ownerCookies);
    expect(afterSecretRes.body.data.items).toHaveLength(1);
    expect(afterSecretRes.body.data.items[0].status).toBe("CONFIRMED");

    // 6. Security & Quality summary endpoints
    const secSummaryRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/security/summary`)
      .set("Cookie", ownerCookies);
    expect(secSummaryRes.status).toBe(200);
    expect(secSummaryRes.body.data.hasScan).toBe(true);
    expect(secSummaryRes.body.data.statusCounts.CONFIRMED).toBe(1);

    const qualitySummaryRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/quality/summary`)
      .set("Cookie", ownerCookies);
    expect(qualitySummaryRes.status).toBe(200);
    expect(qualitySummaryRes.body.data.metrics.maxNestingDepth).toBe(5);
    expect(qualitySummaryRes.body.data.hotspotFiles[0].relativePath).toBe("src/unsafe.ts");
  });

  it("marks scan PARTIAL with explicit scanner errors when Semgrep is missing and OSV hits rate limits", async () => {
    scannerMode = "partial-semgrep-missing-osv-429";
    const cookies = await registerUserAndGetCookies(app, "sec-partial@example.com", "Partial");

    const zipBuf = buildTestZipBuffer([
      {
        name: "requirements.txt",
        content: "django==4.2.0\n",
      },
      {
        name: "app.py",
        content: `def greet(name):\n    return "hi " + name\n`,
      },
    ]);

    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", cookies)
      .field("name", "Partial Scanner Repo")
      .attach("archive", zipBuf, "partial.zip");
    const repoId = uploadRes.body.data.repository.id as string;

    await waitForRepositoryCompleted(app, cookies, repoId);

    const scanRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/scans`)
      .set("Cookie", cookies);
    expect(scanRes.status).toBe(202);

    const finished = await waitForScanFinished(app, cookies, repoId, scanRes.body.data.scan.id);
    expect(finished.status).toBe("PARTIAL");
    expect(finished.semgrepStatus).toBe("SKIPPED_UNAVAILABLE");
    expect(finished.osvStatus).toBe("FAILED");
    expect(finished.secretsStatus).toBe("COMPLETED");
    expect(finished.qualityStatus).toBe("COMPLETED");
    expect(finished.scannerErrors.osv).toContain("429");
  });
});
