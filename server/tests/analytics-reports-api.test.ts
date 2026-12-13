import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/index.js";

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

describe("Part 10 Live Analytics & Reports Integration (PostgreSQL)", () => {
  const app = createApp();
  const ts = Date.now();
  const ownerEmail = `p10-owner-${ts}@example.com`;
  const otherEmail = `p10-other-${ts}@example.com`;
  const emptyEmail = `p10-empty-${ts}@example.com`;

  const syntheticStripeSecret = `${["sk", "live"].join("_")}_51AbCdEfGhIjKlMnOpQrStUvWxYz`;
  let ownerCookies: string[] = [];
  let otherCookies: string[] = [];
  let emptyCookies: string[] = [];

  let repo1Id = "";
  let repo2Id = "";

  beforeAll(async () => {
    ownerCookies = await registerAndCookies(app, ownerEmail, "Analytics Owner");
    otherCookies = await registerAndCookies(app, otherEmail, "Other User");
    emptyCookies = await registerAndCookies(app, emptyEmail, "Empty User");

    const ownerUser = await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } });

    // Repo 1: fully analyzed repository
    const repo1 = await prisma.repository.create({
      data: {
        ownerId: ownerUser.id,
        name: "alpha-service",
        fullName: "acme/alpha-service",
        sourceType: "ZIP",
        status: "COMPLETED",
        codeIntelligenceStatus: "COMPLETED",
        securityScanStatus: "COMPLETED",
        ragIndexStatus: "COMPLETED",
        totalFiles: 12,
        eligibleFiles: 10,
        totalSourceSizeBytes: 24_000,
      },
    });
    repo1Id = repo1.id;

    // Repo 2: freshly ingested, NO completed analysis -> must return "Not enough data"
    const repo2 = await prisma.repository.create({
      data: {
        ownerId: ownerUser.id,
        name: "beta-unscanned",
        fullName: "acme/beta-unscanned",
        sourceType: "GITHUB",
        status: "COMPLETED",
        totalFiles: 4,
        eligibleFiles: 3,
        totalSourceSizeBytes: 4_000,
      },
    });
    repo2Id = repo2.id;

    const fAuth = await prisma.repositoryFile.create({
      data: {
        repositoryId: repo1Id,
        relativePath: "src/auth.ts",
        name: "auth.ts",
        extension: ".ts",
        language: "TypeScript",
        sizeBytes: 1200,
        sha256Hash: "hash-auth",
        lineCount: 45,
        isAnalyzable: true,
      },
    });
    const fApi = await prisma.repositoryFile.create({
      data: {
        repositoryId: repo1Id,
        relativePath: "src/api.py",
        name: "api.py",
        extension: ".py",
        language: "Python",
        sizeBytes: 900,
        sha256Hash: "hash-api",
        lineCount: 30,
        isAnalyzable: true,
      },
    });

    await prisma.embeddingIndex.create({
      data: {
        repositoryId: repo1Id,
        provider: "local-transformers",
        modelName: "Xenova/all-MiniLM-L6-v2",
        dimensions: 384,
        collectionName: "reposentinel_chunks",
        status: "COMPLETED",
        indexedChunkCount: 14,
        lastIndexedAt: new Date("2026-12-10T10:00:00.000Z"),
      },
    });

    await prisma.codeIntelligenceRun.create({
      data: {
        repositoryId: repo1Id,
        status: "COMPLETED",
        filesParsed: 2,
        symbolCount: 5,
        dependencyCount: 2,
        internalDependencyCount: 1,
        externalDependencyCount: 1,
        unresolvedDependencyCount: 0,
        cycleCount: 1,
        completedAt: new Date("2026-12-10T09:30:00.000Z"),
      },
    });

    await prisma.codeSymbol.createMany({
      data: [
        {
          repositoryId: repo1Id,
          fileId: fAuth.id,
          relativePath: "src/auth.ts",
          name: "verifyToken",
          kind: "FUNCTION",
          language: "TypeScript",
          qualifiedName: "verifyToken",
          startLine: 1,
          startColumn: 0,
          endLine: 10,
          endColumn: 1,
          exported: true,
          identityHash: "sym-verifyToken",
        },
        {
          repositoryId: repo1Id,
          fileId: fApi.id,
          relativePath: "src/api.py",
          name: "HealthController",
          kind: "CLASS",
          language: "Python",
          qualifiedName: "HealthController",
          startLine: 1,
          startColumn: 0,
          endLine: 20,
          endColumn: 1,
          exported: false,
          identityHash: "sym-HealthController",
        },
      ],
    });

    await prisma.codeDependency.createMany({
      data: [
        {
          repositoryId: repo1Id,
          sourceFileId: fApi.id,
          targetFileId: fAuth.id,
          sourcePath: "src/api.py",
          targetPath: "src/auth.ts",
          rawSpecifier: "./auth",
          dependencyType: "STATIC_IMPORT",
          resolutionStatus: "INTERNAL_RESOLVED",
          startLine: 1,
          startColumn: 0,
          identityHash: "dep-1",
        },
        {
          repositoryId: repo1Id,
          sourceFileId: fAuth.id,
          targetFileId: null,
          sourcePath: "src/auth.ts",
          targetPath: null,
          rawSpecifier: "jsonwebtoken",
          dependencyType: "STATIC_IMPORT",
          resolutionStatus: "EXTERNAL_PACKAGE",
          startLine: 2,
          startColumn: 0,
          identityHash: "dep-2",
        },
      ],
    });

    await prisma.fileQualityMetric.create({
      data: {
        repositoryId: repo1Id,
        fileId: fAuth.id,
        relativePath: "src/auth.ts",
        language: "TypeScript",
        lineCount: 45,
        functionCount: 3,
        maxCyclomaticComplexity: 16,
        avgCyclomaticComplexity: 8.5,
        maxFunctionLength: 22,
        maxNestingDepth: 4,
        maxParameterCount: 2,
        maintainabilityIndex: 72,
        duplicateBlockCount: 1,
      },
    });

    const scan1 = await prisma.repositoryScan.create({
      data: {
        repositoryId: repo1Id,
        status: "COMPLETED",
        totalFindings: 3,
        criticalCount: 1,
        highCount: 1,
        mediumCount: 0,
        lowCount: 1,
        createdAt: new Date("2026-12-10T11:00:00.000Z"),
        completedAt: new Date("2026-12-10T11:01:00.000Z"),
      },
    });

    // Include formula-injection payload in a finding title & a realistic secret pattern in remediation to verify scrubbing/protection!
    await prisma.scanFinding.createMany({
      data: [
        {
          repositoryId: repo1Id,
          scanId: scan1.id,
          category: "SECURITY",
          severity: "CRITICAL",
          title: `=HYPERLINK("http://evil.example","XSS") unsafe eval`,
          description: "Dangerous dynamic code evaluation",
          ruleId: "js.eval.danger",
          relativePath: "src/auth.ts",
          startLine: 14,
          fingerprint: "fp-1",
          confidence: "HIGH",
          tool: "SEMGREP",
          remediation: `Remove eval; avoid inline token ${syntheticStripeSecret}`,
          status: "OPEN",
          createdAt: new Date("2026-12-10T11:01:00.000Z"),
        },
        {
          repositoryId: repo1Id,
          scanId: scan1.id,
          category: "DEPENDENCY_VULNERABILITY",
          severity: "HIGH",
          title: "CVE-2025-1234 in jsonwebtoken",
          description: "Upgrade dependency",
          ruleId: "OSV-2025-1234",
          relativePath: "package-lock.json",
          startLine: 1,
          fingerprint: "fp-2",
          confidence: "HIGH",
          tool: "OSV",
          status: "FIXED",
          createdAt: new Date("2026-12-11T11:01:00.000Z"),
        },
        {
          repositoryId: repo1Id,
          scanId: scan1.id,
          category: "SECRET",
          severity: "LOW",
          title: "Potential test key pattern",
          description: "Pattern match",
          ruleId: "secret.generic",
          relativePath: "src/auth.ts",
          startLine: 30,
          fingerprint: "fp-3",
          confidence: "LOW",
          tool: "SECRET_SCANNER",
          status: "OPEN",
          createdAt: new Date("2026-12-11T12:00:00.000Z"),
        },
      ],
    });

    // Two completed AI CodeReview sessions for Repo 1 to test historical vs unique latest count separation
    const olderReview = await prisma.codeReview.create({
      data: {
        repositoryId: repo1Id,
        ownerId: ownerUser.id,
        scope: "REPOSITORY",
        status: "COMPLETED",
        filesReviewed: 2,
        findingsCount: 1,
        recommendationsCount: 0,
        createdAt: new Date("2026-12-09T09:00:00.000Z"),
        completedAt: new Date("2026-12-09T09:01:00.000Z"),
      },
    });
    await prisma.reviewFinding.create({
      data: {
        reviewId: olderReview.id,
        repositoryId: repo1Id,
        fileId: fAuth.id,
        category: "BUG",
        severity: "MEDIUM",
        confidence: 0.85,
        title: "Legacy finding superseded by newer review",
        explanation: "Older review observation",
        whyItMatters: "Historical only",
        recommendedFix: "Already re-reviewed",
        relativePath: "src/auth.ts",
        startLine: 5,
        endLine: 8,
        status: "OPEN",
        createdAt: new Date("2026-12-09T09:01:00.000Z"),
      },
    });

    const latestReview = await prisma.codeReview.create({
      data: {
        repositoryId: repo1Id,
        ownerId: ownerUser.id,
        scope: "REPOSITORY",
        status: "COMPLETED",
        filesReviewed: 2,
        findingsCount: 1,
        recommendationsCount: 1,
        createdAt: new Date("2026-12-12T09:00:00.000Z"),
        completedAt: new Date("2026-12-12T09:01:00.000Z"),
      },
    });
    await prisma.reviewFinding.create({
      data: {
        reviewId: latestReview.id,
        repositoryId: repo1Id,
        fileId: fAuth.id,
        category: "ERROR_HANDLING",
        severity: "HIGH",
        confidence: 0.9,
        title: "Unhandled JWT parse exception",
        explanation: "Throws uncaught error on malformed JWT header.",
        whyItMatters: "Can return unhandled 500 responses.",
        recommendedFix: "Wrap jwt.verify in try/catch.",
        relativePath: "src/auth.ts",
        startLine: 10,
        endLine: 15,
        status: "OPEN",
        createdAt: new Date("2026-12-12T09:01:00.000Z"),
      },
    });
    const rec = await prisma.refactoringRecommendation.create({
      data: {
        reviewId: latestReview.id,
        repositoryId: repo1Id,
        fileId: fAuth.id,
        title: "=Extract verifyAuth helper",
        problemDescription: "Verification mixes parsing, header extraction.",
        expectedBenefit: "Easier testing",
        proposedSolution: "Split helper function",
        estimatedComplexity: "LOW",
        riskLevel: "LOW",
        relativePath: "src/auth.ts",
        startLine: 1,
        endLine: 20,
      },
    });
    await prisma.proposedPatch.create({
      data: {
        repositoryId: repo1Id,
        reviewId: latestReview.id,
        recommendationId: rec.id,
        fileId: fAuth.id,
        relativePath: "src/auth.ts",
        originalContentHash: "hash-auth",
        originalSnippet: "return true;",
        proposedReplacement: "return Boolean(token);",
        startLine: 5,
        endLine: 5,
        unifiedDiff: "--- a/src/auth.ts\n+++ b/src/auth.ts",
        explanation: "Guard truthiness",
        validationStatus: "VALID",
        validationMessage: "OK",
        syntaxChecked: true,
        syntaxValid: true,
        applied: false,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, otherEmail, emptyEmail] } },
    });
    await disconnectDatabase();
  });

  it("enforces authentication, handles empty users honestly, and verifies all Part 10 dashboards, isolation & PDF/CSV exports", async () => {
    // 1. Auth enforcement
    expect((await request(app).get("/api/v1/analytics/overview")).status).toBe(401);
    expect(
      (
        await request(app)
          .post("/api/v1/reports/generate")
          .send({ reportType: "SECURITY", format: "CSV" })
      ).status,
    ).toBe(401);

    // 2. Empty user dashboard returns zeros and no fabricated trends
    const emptyOv = await request(app)
      .get("/api/v1/analytics/overview")
      .set("Cookie", emptyCookies);
    expect(emptyOv.status).toBe(200);
    expect(emptyOv.body.data.kpis.totalRepositories).toBe(0);
    expect(emptyOv.body.data.healthSummary.averageScore).toBeNull();

    const emptyTrends = await request(app)
      .get("/api/v1/analytics/security/trends")
      .set("Cookie", emptyCookies);
    expect(emptyTrends.status).toBe(200);
    expect(emptyTrends.body.data.buckets).toEqual([]);

    // 3. Global Executive Overview for Owner A
    const ovRes = await request(app).get("/api/v1/analytics/overview").set("Cookie", ownerCookies);
    expect(ovRes.status).toBe(200);
    const kpis = ovRes.body.data.kpis;
    expect(kpis.totalRepositories).toBe(2);
    expect(kpis.analyzedRepositories).toBe(1);
    expect(kpis.totalSourceFiles).toBe(13);
    expect(kpis.totalIndexedChunks).toBe(14);
    expect(kpis.securityFindingsTotal).toBe(3);
    expect(kpis.securityFindingsOpen).toBe(2);
    expect(kpis.securityFindingsResolved).toBe(1);
    expect(kpis.securityCriticalHighOpen).toBe(1);
    expect(kpis.codeReviewSessionsTotal).toBe(2);
    expect(kpis.codeReviewSessionsCompleted).toBe(2);
    expect(kpis.reviewFindingsHistoricalTotal).toBe(2);
    // Latest completed review for Repo 1 has 1 open finding (must NOT double-count older review!)
    expect(kpis.reviewFindingsUniqueCurrentTotal).toBe(1);
    expect(kpis.reviewFindingsUniqueCurrentOpen).toBe(1);

    // 4. Repository Health: Repo 1 scored vs Repo 2 "Not enough data"
    const healthRes = await request(app)
      .get("/api/v1/analytics/repository-health")
      .set("Cookie", ownerCookies);
    expect(healthRes.status).toBe(200);
    const h1 = healthRes.body.data.items.find(
      (i: { repositoryId: string }) => i.repositoryId === repo1Id,
    );
    const h2 = healthRes.body.data.items.find(
      (i: { repositoryId: string }) => i.repositoryId === repo2Id,
    );
    expect(h1.status).toBe("SCORED");
    expect(typeof h1.score).toBe("number");
    expect(h2.status).toBe("INSUFFICIENT_DATA");
    expect(h2.score).toBeNull();
    expect(h2.label).toBe("Not enough data");

    // 5. Repository Analytics & History
    const repoAnalytics = await request(app)
      .get(`/api/v1/repositories/${repo1Id}/analytics`)
      .set("Cookie", ownerCookies);
    expect(repoAnalytics.status).toBe(200);
    expect(repoAnalytics.body.data.composition.languageDistribution.length).toBe(2);
    expect(repoAnalytics.body.data.codeIntelligence.totalSymbols).toBe(2);
    expect(repoAnalytics.body.data.codeIntelligence.cycleCount).toBe(1);
    expect(repoAnalytics.body.data.codeQuality.maxCyclomaticComplexity).toBe(16);

    const repoHistory = await request(app)
      .get(`/api/v1/repositories/${repo1Id}/analytics/history`)
      .set("Cookie", ownerCookies);
    expect(repoHistory.status).toBe(200);
    expect(repoHistory.body.data.securityScans).toHaveLength(1);
    expect(repoHistory.body.data.codeReviews).toHaveLength(2);

    // 6. Security Analytics (summary, date-filtered trends, paginated table)
    const secSum = await request(app)
      .get("/api/v1/analytics/security/summary")
      .set("Cookie", ownerCookies);
    expect(secSum.status).toBe(200);
    expect(secSum.body.data.kpis.totalFindings).toBe(3);
    expect(secSum.body.data.kpis.dependencyVulnerabilities).toBe(1);
    expect(secSum.body.data.kpis.secretFindings).toBe(1);

    const secTrends = await request(app)
      .get(
        "/api/v1/analytics/security/trends?from=2026-12-10T00:00:00.000Z&to=2026-12-12T23:59:59.000Z&interval=day",
      )
      .set("Cookie", ownerCookies);
    expect(secTrends.status).toBe(200);
    expect(secTrends.body.data.buckets).toHaveLength(2); // Dec 10 and Dec 11 only!

    const secTable = await request(app)
      .get("/api/v1/analytics/security/findings?severity=CRITICAL&page=1&limit=10")
      .set("Cookie", ownerCookies);
    expect(secTable.status).toBe(200);
    expect(secTable.body.data.items).toHaveLength(1);

    // Invalid date filter rejected with 400
    const badRange = await request(app)
      .get(
        "/api/v1/analytics/security/trends?from=2026-12-12T00:00:00.000Z&to=2026-12-01T00:00:00.000Z",
      )
      .set("Cookie", ownerCookies);
    expect(badRange.status).toBe(400);

    // 7. Code Review Analytics
    const revSum = await request(app)
      .get("/api/v1/analytics/code-reviews/summary")
      .set("Cookie", ownerCookies);
    expect(revSum.status).toBe(200);
    expect(revSum.body.data.sessions.completed).toBe(2);
    expect(revSum.body.data.historicalFindingsCount).toBe(2);
    expect(revSum.body.data.uniqueCurrentFindings.total).toBe(1);
    expect(revSum.body.data.recommendations.total).toBe(1);
    expect(revSum.body.data.patches.total).toBe(1);
    expect(revSum.body.data.patches.appliedCount).toBe(0);

    // 8. PDF & CSV Report Generation + Formula Injection + Secret Scrubbing
    const pdfRes = await request(app)
      .post("/api/v1/reports/generate")
      .set("Cookie", ownerCookies)
      .send({ reportType: "COMBINED_INTELLIGENCE", format: "PDF", repositoryId: repo1Id });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    const pdfBuf = Buffer.isBuffer(pdfRes.body) ? pdfRes.body : Buffer.from(pdfRes.text, "latin1");
    expect(pdfBuf.subarray(0, 7).toString("latin1")).toBe("%PDF-1.");
    expect(pdfBuf.toString("latin1")).not.toContain(syntheticStripeSecret);

    const csvSecRes = await request(app)
      .post("/api/v1/reports/generate")
      .set("Cookie", ownerCookies)
      .send({ reportType: "SECURITY", format: "CSV", repositoryId: repo1Id });
    expect(csvSecRes.status).toBe(200);
    expect(csvSecRes.headers["content-type"]).toContain("text/csv");
    // Formula injection neutralized + secret scrubbed
    expect(csvSecRes.text).toContain(`"'=HYPERLINK(""http://evil.example"",""XSS"") unsafe eval"`);
    expect(csvSecRes.text).toContain("[REDACTED_SECRET]");
    expect(csvSecRes.text).not.toContain(syntheticStripeSecret);

    const csvRecRes = await request(app)
      .post("/api/v1/reports/generate")
      .set("Cookie", ownerCookies)
      .send({ reportType: "REFACTORING_RECOMMENDATIONS", format: "CSV", repositoryId: repo1Id });
    expect(csvRecRes.status).toBe(200);
    expect(csvRecRes.text).toContain(`"'=Extract verifyAuth helper"`);

    // 9. Cross-user isolation (Other User gets 404 on repo-scoped endpoints & reports)
    const idorRepoAnalytics = await request(app)
      .get(`/api/v1/repositories/${repo1Id}/analytics`)
      .set("Cookie", otherCookies);
    expect(idorRepoAnalytics.status).toBe(404);

    const idorSecurityFilter = await request(app)
      .get(`/api/v1/analytics/security/summary?repositoryId=${repo1Id}`)
      .set("Cookie", otherCookies);
    expect(idorSecurityFilter.status).toBe(404);

    const idorReport = await request(app)
      .post("/api/v1/reports/generate")
      .set("Cookie", otherCookies)
      .send({ reportType: "SECURITY", format: "CSV", repositoryId: repo1Id });
    expect(idorReport.status).toBe(404);
  });
});
