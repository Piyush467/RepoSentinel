import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectDatabase, env, prisma } from "../src/config/index.js";
import {
  closeRepositoryIngestionQueue,
  getRepositoryIngestionQueue,
} from "../src/queues/repository-ingestion.queue.js";
import {
  processRepositoryIngestionJob,
  resolveRepositoryStorageDir,
  type FetchLike,
} from "../src/services/repository-ingestion/index.js";
import { createRepositoryIngestionWorker } from "../src/workers/repository-ingestion.worker.js";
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

async function waitForRepositoryStatus(
  app: ReturnType<typeof createApp>,
  cookies: string[],
  repositoryId: string,
  targetStatuses: string[],
  timeoutMs = 10_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const statusRes = await request(app)
      .get(`/api/v1/repositories/${repositoryId}/status`)
      .set("Cookie", cookies);

    if (statusRes.status === 200 && targetStatuses.includes(statusRes.body.data.status)) {
      return statusRes.body.data;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `Timed out waiting for repository ${repositoryId} to reach ${targetStatuses.join("/")}`,
  );
}

describe("Repositories API, Ownership & BullMQ Ingestion Integration", () => {
  const app = createApp();
  let workerHandle: ReturnType<typeof createRepositoryIngestionWorker>;
  let mockGitHubMode: "success" | "fail-404" = "success";

  const mockGitHubZipBuffer = buildTestZipBuffer([
    { name: "octocat-demo-sha1234/", content: "" },
    { name: "octocat-demo-sha1234/src/index.ts", content: "export const hello = 'world';\n" },
    { name: "octocat-demo-sha1234/README.md", content: "# Demo Repo\n" },
  ]);

  const mockFetch: FetchLike = async (url) => {
    if (mockGitHubMode === "fail-404") {
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }

    if (url === "https://api.github.com/repos/octocat/demo") {
      return new Response(
        JSON.stringify({
          name: "demo",
          full_name: "octocat/demo",
          description: "Public demo repository",
          default_branch: "main",
          private: false,
        }),
        { status: 200 },
      );
    }

    if (url === "https://api.github.com/repos/octocat/demo/commits/main") {
      return new Response(JSON.stringify({ sha: "1234567890abcdef" }), { status: 200 });
    }

    if (url === "https://api.github.com/repos/octocat/demo/zipball/main") {
      return new Response(new Uint8Array(mockGitHubZipBuffer), {
        status: 200,
        headers: { "content-length": String(mockGitHubZipBuffer.length) },
      });
    }

    return new Response("Not Found", { status: 404 });
  };

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("reposentinel_test")) {
      throw new Error(
        `Refusing to run destructive test cleanup against non-test database: ${process.env.DATABASE_URL}`,
      );
    }

    await fs.rm(env.REPOSITORY_STORAGE_PATH, { recursive: true, force: true });
    // Ensure queue is drained before tests and attach worker with mocked GitHub fetch
    const queue = getRepositoryIngestionQueue();
    await queue.obliterate({ force: true }).catch(() => undefined);

    workerHandle = createRepositoryIngestionWorker({
      concurrency: 1,
      processorDeps: { fetchImpl: mockFetch },
    });
    await workerHandle.worker.waitUntilReady();
  });

  beforeEach(async () => {
    mockGitHubMode = "success";
    await prisma.repositoryFile.deleteMany();
    await prisma.repositoryIngestionJob.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await workerHandle?.close();
    await closeRepositoryIngestionQueue();
    await prisma.repositoryFile.deleteMany();
    await prisma.repositoryIngestionJob.deleteMany();
    await prisma.repository.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.user.deleteMany();
    await fs.rm(env.REPOSITORY_STORAGE_PATH, { recursive: true, force: true });
    await disconnectDatabase();
  });

  it("rejects unauthenticated repository requests with HTTP 401", async () => {
    const res = await request(app).get("/api/v1/repositories");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("UNAUTHENTICATED");
  });

  it("rejects invalid non-ZIP uploads and invalid GitHub URLs", async () => {
    const cookies = await registerUserAndGetCookies(app, "validator@example.com", "Validator");

    const invalidZip = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", cookies)
      .attach("archive", Buffer.from("not-a-zip"), "notes.txt");
    expect(invalidZip.status).toBe(400);

    const fakeZipHeader = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", cookies)
      .attach("archive", Buffer.from("NOT_PK_HEADER_BYTES"), "fake.zip");
    expect(fakeZipHeader.status).toBe(400);
    expect(fakeZipHeader.body.code).toBe("INVALID_ARCHIVE");

    const invalidGithub = await request(app)
      .post("/api/v1/repositories/github")
      .set("Cookie", cookies)
      .send({ githubUrl: "https://evil.example.com/owner/repo" });
    expect(invalidGithub.status).toBe(400);
    expect(invalidGithub.body.code).toBe("VALIDATION_ERROR");
  });

  it("ingests a valid ZIP upload via BullMQ worker, lists files, enforces ownership, and cleans up on delete", async () => {
    const ownerCookies = await registerUserAndGetCookies(app, "owner@example.com", "Owner");
    const otherCookies = await registerUserAndGetCookies(app, "other@example.com", "Other");

    const zipBuffer = buildTestZipBuffer([
      { name: "src/app.ts", content: "export const app = 1;\n" },
      { name: "src/helper.py", content: "def helper():\n    return True\n" },
      { name: "node_modules/ignored/index.js", content: "module.exports = 1;" },
    ]);

    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", ownerCookies)
      .field("name", "sample-zip-project")
      .field("description", "Uploaded test archive")
      .attach("archive", zipBuffer, "sample-zip-project.zip");

    expect(uploadRes.status).toBe(202);
    const repoId = uploadRes.body.data.repository.id as string;
    expect(uploadRes.body.data.repository.storagePath).toBeUndefined();

    const completedStatus = await waitForRepositoryStatus(app, ownerCookies, repoId, [
      "COMPLETED",
      "FAILED",
    ]);
    expect(completedStatus.status).toBe("COMPLETED");
    expect(completedStatus.eligibleFiles).toBe(2);
    expect(completedStatus.totalFiles).toBe(2);

    // Owner list & detail
    const listRes = await request(app).get("/api/v1/repositories").set("Cookie", ownerCookies);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.repositories).toHaveLength(1);
    expect(listRes.body.data.repositories[0].storagePath).toBeUndefined();

    const detailRes = await request(app)
      .get(`/api/v1/repositories/${repoId}`)
      .set("Cookie", ownerCookies);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.repository.storagePath).toBeUndefined();
    expect(detailRes.body.data.repository.languageStats).toMatchObject({
      TypeScript: { fileCount: 1 },
      Python: { fileCount: 1 },
    });

    // Paginated & filtered file listing
    const filesRes = await request(app)
      .get(`/api/v1/repositories/${repoId}/files?page=1&limit=10&language=TypeScript`)
      .set("Cookie", ownerCookies);
    expect(filesRes.status).toBe(200);
    expect(filesRes.body.data.items).toHaveLength(1);
    expect(filesRes.body.data.items[0].relativePath).toBe("src/app.ts");

    // Cross-user IDOR protection
    expect(
      (await request(app).get(`/api/v1/repositories/${repoId}`).set("Cookie", otherCookies)).status,
    ).toBe(404);
    expect(
      (await request(app).get(`/api/v1/repositories/${repoId}/files`).set("Cookie", otherCookies))
        .status,
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/v1/repositories/${repoId}`).set("Cookie", otherCookies))
        .status,
    ).toBe(404);

    // Verify storage directory exists on disk before deletion, and temp files are cleaned
    const storageDir = resolveRepositoryStorageDir(repoId);
    await expect(fs.stat(path.join(storageDir, "src/app.ts"))).resolves.toBeDefined();
    const tmpEntries = await fs.readdir(path.join(env.REPOSITORY_STORAGE_PATH, "_tmp"));
    expect(tmpEntries).toHaveLength(0);

    // Delete repository & verify disk + DB cleanup
    const deleteRes = await request(app)
      .delete(`/api/v1/repositories/${repoId}`)
      .set("Cookie", ownerCookies);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data).toEqual({ deleted: true, id: repoId });
    await expect(fs.stat(storageDir)).rejects.toThrow();
  });

  it("handles GitHub import, duplicate prevention, failure, and retry cleanly", async () => {
    const cookies = await registerUserAndGetCookies(app, "githubuser@example.com", "GitHub User");
    mockGitHubMode = "fail-404";

    const firstImport = await request(app)
      .post("/api/v1/repositories/github")
      .set("Cookie", cookies)
      .send({ githubUrl: "https://github.com/octocat/demo" });
    expect(firstImport.status).toBe(202);
    const repoId = firstImport.body.data.repository.id as string;

    const failedStatus = await waitForRepositoryStatus(app, cookies, repoId, ["FAILED"]);
    expect(failedStatus.status).toBe("FAILED");
    expect(failedStatus.errorMessage).toContain("not found");

    // Now simulate GitHub recovery and retry
    mockGitHubMode = "success";
    const retryRes = await request(app)
      .post(`/api/v1/repositories/${repoId}/retry`)
      .set("Cookie", cookies);
    expect(retryRes.status).toBe(202);

    const completedStatus = await waitForRepositoryStatus(app, cookies, repoId, ["COMPLETED"]);
    expect(completedStatus.status).toBe("COMPLETED");
    expect(completedStatus.eligibleFiles).toBe(2);

    // Duplicate active/completed GitHub import rejected with 409
    const duplicateRes = await request(app)
      .post("/api/v1/repositories/github")
      .set("Cookie", cookies)
      .send({ githubUrl: "https://github.com/octocat/demo" });
    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.code).toBe("REPOSITORY_ALREADY_EXISTS");
  });

  it("marks unsafe ZIP upload as FAILED, cleans temp file, and avoids corrupting storage on repeated execution", async () => {
    const cookies = await registerUserAndGetCookies(app, "unsafe@example.com", "Unsafe Tester");

    const unsafeZip = buildTestZipBuffer([{ name: "../escape.ts", content: "bad" }]);
    const uploadRes = await request(app)
      .post("/api/v1/repositories/upload")
      .set("Cookie", cookies)
      .attach("archive", unsafeZip, "unsafe.zip");
    expect(uploadRes.status).toBe(202);

    const repoId = uploadRes.body.data.repository.id as string;
    const failed = await waitForRepositoryStatus(app, cookies, repoId, ["FAILED"]);
    expect(failed.status).toBe("FAILED");
    expect(failed.errorMessage).toContain("traversal");

    const tmpEntries = await fs.readdir(path.join(env.REPOSITORY_STORAGE_PATH, "_tmp"));
    expect(tmpEntries).toHaveLength(0);

    const retryZip = await request(app)
      .post(`/api/v1/repositories/${repoId}/retry`)
      .set("Cookie", cookies);
    expect(retryZip.status).toBe(400);
    expect(retryZip.body.code).toBe("ZIP_RETRY_REQUIRES_REUPLOAD");

    // Idempotency check: re-running processor with a valid temp file does not duplicate RepositoryFile rows
    const validZipPath = path.join(
      env.REPOSITORY_STORAGE_PATH,
      "_tmp",
      `manual-${crypto.randomUUID()}.zip`,
    );
    await fs.writeFile(
      validZipPath,
      buildTestZipBuffer([{ name: "index.ts", content: "export const x = 1;\n" }]),
    );
    const job = await prisma.repositoryIngestionJob.findFirstOrThrow({
      where: { repositoryId: repoId },
    });
    await processRepositoryIngestionJob({
      repositoryId: repoId,
      jobId: job.id,
      sourceType: "ZIP",
      tempArchivePath: validZipPath,
    });
    const fileCount = await prisma.repositoryFile.count({ where: { repositoryId: repoId } });
    expect(fileCount).toBe(1);
  });
});
