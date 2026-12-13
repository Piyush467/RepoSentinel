import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, prisma } from "../src/config/index.js";
import {
  encryptGitHubSecret,
  generatePublishPreviewForAnalysis,
  publishPullRequestAnalysisToGitHub,
} from "../src/services/github/index.js";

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

describe("Part 11 API Authorization, Automation Policy & Safe Review Publishing", () => {
  const app = createApp();
  const ts = Date.now();
  const ownerEmail = `p11-api-owner-${ts}@example.com`;
  const otherEmail = `p11-api-other-${ts}@example.com`;

  const syntheticToken = `${["gho", "syntheticApiPublishToken987654"].join("_")}`;
  let ownerCookies: string[] = [];
  let otherCookies: string[] = [];
  let ownerId = "";
  let otherId = "";
  let repositoryId = "";
  let repoLinkId = "";
  let pullRequestId = "";
  let analysisId = "";

  const headSha = "cafebabe1234567890cafebabe12345678901234";

  beforeAll(async () => {
    ownerCookies = await registerAndCookies(app, ownerEmail, "GitHub Owner");
    otherCookies = await registerAndCookies(app, otherEmail, "Other User");

    const owner = await prisma.user.findUniqueOrThrow({ where: { email: ownerEmail } });
    const other = await prisma.user.findUniqueOrThrow({ where: { email: otherEmail } });
    ownerId = owner.id;
    otherId = other.id;

    const repo = await prisma.repository.create({
      data: {
        ownerId,
        name: "api-publish-repo",
        fullName: "acme/api-publish-repo",
        sourceType: "GITHUB",
        githubOwner: "acme",
        githubRepo: "api-publish-repo",
        status: "COMPLETED",
      },
    });
    repositoryId = repo.id;

    const enc = encryptGitHubSecret(syntheticToken, `github-token:${ownerId}`);
    const conn = await prisma.gitHubConnection.create({
      data: {
        userId: ownerId,
        githubUserId: `gh-owner-${ts}`,
        githubLogin: "acme-owner",
        status: "ACTIVE",
        scopes: ["read:user"],
        accessTokenCiphertext: enc.ciphertext,
        accessTokenIv: enc.iv,
        accessTokenAuthTag: enc.authTag,
        tokenKeyVersion: enc.keyVersion,
      },
    });

    const link = await prisma.gitHubRepoLink.create({
      data: {
        repositoryId,
        ownerId,
        connectionId: conn.id,
        githubRepoId: "11223344",
        githubOwner: "acme",
        githubRepo: "api-publish-repo",
        fullName: "acme/api-publish-repo",
        htmlUrl: "https://github.com/acme/api-publish-repo",
        defaultBranch: "main",
        dryRunOnly: true,
      },
    });
    repoLinkId = link.id;

    const pr = await prisma.gitHubPullRequest.create({
      data: {
        repoLinkId,
        repositoryId,
        prNumber: 7,
        githubPrId: "7001",
        title: "Harden webhook signature check",
        state: "OPEN",
        authorLogin: "acme-owner",
        baseBranch: "main",
        baseSha: "base1111",
        headBranch: "fix/webhook",
        headSha,
        htmlUrl: "https://github.com/acme/api-publish-repo/pull/7",
        changedFilesCount: 1,
      },
    });
    pullRequestId = pr.id;

    await prisma.gitHubPullRequestFile.create({
      data: {
        pullRequestId,
        headSha,
        filename: "src/auth.ts",
        status: "MODIFIED",
        additions: 2,
        deletions: 1,
        changes: 3,
        validRightLines: [14, 15],
      },
    });

    const analysis = await prisma.gitHubPrAnalysis.create({
      data: {
        repoLinkId,
        pullRequestId,
        repositoryId,
        ownerId,
        headSha,
        status: "COMPLETED",
        publishStatus: "DRY_RUN_READY",
        totalChangedFiles: 1,
        analyzedFilesCount: 1,
        mappedFindingsCount: 2,
        rejectedFindingsCount: 0,
        summaryMarkdown: "Found 2 items on changed lines.",
        mappedComments: [
          {
            findingId: "f-1",
            path: "src/auth.ts",
            line: 14,
            side: "RIGHT",
            severity: "HIGH",
            confidence: 0.9,
            category: "SECURITY",
            title: "Already posted finding",
            body: "**[HIGH] Already posted finding**\nDuplicate comment check",
            explanation: "Already posted earlier.",
            recommendedFix: "Fix A",
          },
          {
            findingId: "f-2",
            path: "src/auth.ts",
            line: 15,
            side: "RIGHT",
            severity: "MEDIUM",
            confidence: 0.85,
            category: "ERROR_HANDLING",
            title: "Missing signature length check",
            body: "**[MEDIUM] Missing signature length check**\nValidate buffer byte length before timingSafeEqual.",
            explanation: "Prevents RangeError on mismatched digests.",
            recommendedFix: "Check buffer byte length first.",
          },
        ],
        rejectedFindings: [],
      },
    });
    analysisId = analysis.id;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [ownerId, otherId] } } });
    await disconnectDatabase();
  });

  it("returns sanitized GitHub overview without ever exposing token ciphertexts or secrets", async () => {
    const res = await request(app).get("/api/v1/github/overview").set("Cookie", ownerCookies);
    expect(res.status).toBe(200);
    expect(res.body.data.connection.githubLogin).toBe("acme-owner");

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain(syntheticToken);
    expect(serialized).not.toContain("Ciphertext");
    expect(serialized).not.toContain("AuthTag");
  });

  it("enforces owner isolation across repository GitHub links, PR details, and automation settings", async () => {
    const unauth = await request(app).get(`/api/v1/repositories/${repositoryId}/github`);
    expect(unauth.status).toBe(401);

    const crossRepo = await request(app)
      .get(`/api/v1/repositories/${repositoryId}/github`)
      .set("Cookie", otherCookies);
    expect(crossRepo.status).toBe(404);

    const crossPublish = await request(app)
      .post(
        `/api/v1/repositories/${repositoryId}/github/pull-requests/7/analyses/${analysisId}/publish`,
      )
      .set("Cookie", otherCookies)
      .send({ confirmPublish: true });
    expect(crossPublish.status).toBe(404);

    // Owner updates automation policy; dryRunOnly forces autoPublishEnabled=false
    const patchRes = await request(app)
      .patch(`/api/v1/repositories/${repositoryId}/github/automation`)
      .set("Cookie", ownerCookies)
      .send({
        autoReviewEnabled: true,
        dryRunOnly: true,
        autoPublishEnabled: true,
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.link.automation.autoReviewEnabled).toBe(true);
    expect(patchRes.body.data.link.automation.dryRunOnly).toBe(true);
    expect(patchRes.body.data.link.automation.autoPublishEnabled).toBe(false);

    // Explicit confirmation required on HTTP publish route
    const noConfirmRes = await request(app)
      .post(
        `/api/v1/repositories/${repositoryId}/github/pull-requests/7/analyses/${analysisId}/publish`,
      )
      .set("Cookie", ownerCookies)
      .send({ confirmPublish: false });
    expect(noConfirmRes.status).toBe(400);
  });

  it("rejects publishing when live PR head SHA is stale, and deduplicates/publishes when current", async () => {
    const staleFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          number: 7,
          state: "open",
          head: { sha: "different-newer-sha-999" },
        }),
        { status: 200 },
      );

    const stalePreview = await generatePublishPreviewForAnalysis(
      ownerId,
      repositoryId,
      7,
      analysisId,
      { fetchImpl: staleFetch },
    );
    expect(stalePreview.stale).toBe(true);
    expect(stalePreview.canPublish).toBe(false);

    await expect(
      publishPullRequestAnalysisToGitHub(ownerId, repositoryId, 7, analysisId, {
        fetchImpl: staleFetch,
      }),
    ).rejects.toMatchObject({ code: "GITHUB_PR_STALE_HEAD" });

    // Restore PR headSha for current revision test
    await prisma.gitHubPullRequest.update({
      where: { id: pullRequestId },
      data: { headSha },
    });

    let postedPayload: {
      commit_id: string;
      body: string;
      event: string;
      comments: Array<{ path: string; line: number; body: string }>;
    } | null = null;

    const currentFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/pulls/7")) {
        return new Response(JSON.stringify({ number: 7, state: "open", head: { sha: headSha } }), {
          status: 200,
        });
      }
      if (url.includes("/pulls/7/comments")) {
        return new Response(
          JSON.stringify([
            {
              id: 8801,
              path: "src/auth.ts",
              line: 14,
              commit_id: headSha,
              body: "**[HIGH] Already posted finding**\nDuplicate check",
            },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith("/pulls/7/reviews") && init?.method === "POST") {
        postedPayload = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            id: 99123,
            html_url: "https://github.com/acme/api-publish-repo/pull/7#pullrequestreview-99123",
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const published = await publishPullRequestAnalysisToGitHub(
      ownerId,
      repositoryId,
      7,
      analysisId,
      { fetchImpl: currentFetch },
    );

    expect(published.publishStatus).toBe("PUBLISHED");
    expect(published.publishedReviewId).toBe("99123");
    expect(published.publishedHeadSha).toBe(headSha);
    expect(postedPayload).not.toBeNull();
    // Duplicate comment f-1 (line 14) must be skipped, only f-2 (line 15) posted!
    expect(postedPayload!.comments).toHaveLength(1);
    expect(postedPayload!.comments[0]!.line).toBe(15);
    expect(postedPayload!.body).toContain("RepoSentinel");
  });
});
