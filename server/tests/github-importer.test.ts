import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  downloadPublicGitHubArchive,
  extractZipSafely,
  fetchPublicGitHubMetadata,
  parseGitHubRepositoryUrl,
  type FetchLike,
} from "../src/services/repository-ingestion/index.js";
import { buildTestZipBuffer } from "./helpers/zip-builder.js";

describe("GitHub Importer & SSRF Protections", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "rs-github-test-"));
  });

  afterEach(async () => {
    await fs.rm(workDir, { recursive: true, force: true });
  });

  it("parses valid public GitHub repository and branch URLs", () => {
    expect(parseGitHubRepositoryUrl("https://github.com/vercel/next.js")).toEqual({
      owner: "vercel",
      repo: "next.js",
      requestedBranch: null,
      canonicalUrl: "https://github.com/vercel/next.js",
    });

    expect(parseGitHubRepositoryUrl("https://github.com/owner/repo/tree/feature/auth")).toEqual({
      owner: "owner",
      repo: "repo",
      requestedBranch: "feature/auth",
      canonicalUrl: "https://github.com/owner/repo",
    });
  });

  it("rejects insecure, non-GitHub, credentialed, or malformed URLs", () => {
    const invalidUrls = [
      "http://github.com/owner/repo",
      "https://user:token@github.com/owner/repo",
      "https://gitlab.com/owner/repo",
      "https://127.0.0.1/owner/repo",
      "https://github.com/owner/../evil",
      "https://github.com/only-owner",
      "https://github.com/owner/repo/issues/1",
    ];

    for (const url of invalidUrls) {
      expect(() => parseGitHubRepositoryUrl(url)).toThrow();
    }
  });

  it("handles missing repositories (404), private repositories, rate limits, and timeouts", async () => {
    const parsed = parseGitHubRepositoryUrl("https://github.com/octocat/hello-world");

    const notFoundFetch: FetchLike = async () =>
      new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    await expect(
      fetchPublicGitHubMetadata(parsed, { fetchImpl: notFoundFetch }),
    ).rejects.toMatchObject({ statusCode: 404, code: "GITHUB_REPOSITORY_NOT_FOUND" });

    const privateRepoFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          name: "hello-world",
          full_name: "octocat/hello-world",
          default_branch: "main",
          private: true,
        }),
        { status: 200 },
      );
    await expect(
      fetchPublicGitHubMetadata(parsed, { fetchImpl: privateRepoFetch }),
    ).rejects.toMatchObject({ statusCode: 403, code: "GITHUB_PRIVATE_UNSUPPORTED" });

    const rateLimitFetch: FetchLike = async () =>
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
      });
    await expect(
      fetchPublicGitHubMetadata(parsed, { fetchImpl: rateLimitFetch }),
    ).rejects.toMatchObject({ statusCode: 429, code: "GITHUB_RATE_LIMIT_EXCEEDED" });

    const timeoutFetch: FetchLike = async () => {
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    };
    await expect(
      fetchPublicGitHubMetadata(parsed, { fetchImpl: timeoutFetch }),
    ).rejects.toMatchObject({ statusCode: 504, code: "GITHUB_TIMEOUT" });
  });

  it("blocks redirects to non-GitHub hosts during archive download", async () => {
    const metadata = {
      owner: "octocat",
      repo: "hello-world",
      fullName: "octocat/hello-world",
      description: null,
      resolvedBranch: "main",
      commitSha: "abc1234",
      canonicalUrl: "https://github.com/octocat/hello-world",
    };

    const evilRedirectFetch: FetchLike = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://evil.example.com/archive.zip" },
      });

    await expect(
      downloadPublicGitHubArchive(metadata, path.join(workDir, "repo.zip"), {
        fetchImpl: evilRedirectFetch,
      }),
    ).rejects.toMatchObject({ statusCode: 502, code: "GITHUB_DISALLOWED_HOST" });
  });

  it("downloads archive via allowed codeload redirect and strips GitHub wrapper directory", async () => {
    const zipBuffer = buildTestZipBuffer([
      { name: "octocat-hello-world-abc1234/", content: "" },
      { name: "octocat-hello-world-abc1234/src/app.ts", content: "export const ok = true;\n" },
    ]);

    const mockFetch: FetchLike = async (url) => {
      if (url === "https://api.github.com/repos/octocat/hello-world") {
        return new Response(
          JSON.stringify({
            name: "hello-world",
            full_name: "octocat/hello-world",
            description: "Demo repo",
            default_branch: "main",
            private: false,
          }),
          { status: 200 },
        );
      }

      if (url === "https://api.github.com/repos/octocat/hello-world/commits/main") {
        return new Response(JSON.stringify({ sha: "abc1234567890" }), { status: 200 });
      }

      if (url === "https://api.github.com/repos/octocat/hello-world/zipball/main") {
        return new Response(null, {
          status: 302,
          headers: { location: "https://codeload.github.com/octocat/hello-world/legacy.zip/main" },
        });
      }

      if (url === "https://codeload.github.com/octocat/hello-world/legacy.zip/main") {
        return new Response(new Uint8Array(zipBuffer), {
          status: 200,
          headers: { "content-length": String(zipBuffer.length) },
        });
      }

      return new Response("Not found", { status: 404 });
    };

    const parsed = parseGitHubRepositoryUrl("https://github.com/octocat/hello-world");
    const metadata = await fetchPublicGitHubMetadata(parsed, { fetchImpl: mockFetch });
    expect(metadata.commitSha).toBe("abc1234567890");

    const zipPath = path.join(workDir, "github.zip");
    const downloaded = await downloadPublicGitHubArchive(metadata, zipPath, {
      fetchImpl: mockFetch,
    });
    expect(downloaded.downloadedBytes).toBe(zipBuffer.length);

    const extractDir = path.join(workDir, "extracted");
    await extractZipSafely(zipPath, extractDir, { stripTopLevelDir: true });

    const extractedContent = await fs.readFile(path.join(extractDir, "src/app.ts"), "utf8");
    expect(extractedContent).toBe("export const ok = true;\n");
  });
});
