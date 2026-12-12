import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { isValidGitHubRepositoryUrl } from "@reposentinel/shared";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

const ALLOWED_GITHUB_ARCHIVE_HOSTS = new Set([
  "github.com",
  "api.github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
]);

const MAX_REDIRECTS = 3;

const githubRepoApiSchema = z.object({
  name: z.string(),
  full_name: z.string(),
  description: z.string().nullable().optional(),
  default_branch: z.string().min(1),
  private: z.boolean(),
});

const githubCommitApiSchema = z.object({
  sha: z.string().min(7),
});

export interface ParsedGitHubUrl {
  owner: string;
  repo: string;
  requestedBranch: string | null;
  canonicalUrl: string;
}

export interface GitHubImportMetadata {
  owner: string;
  repo: string;
  fullName: string;
  description: string | null;
  resolvedBranch: string;
  commitSha: string | null;
  canonicalUrl: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function parseGitHubRepositoryUrl(rawUrl: string): ParsedGitHubUrl {
  const trimmed = rawUrl.trim();
  if (!isValidGitHubRepositoryUrl(trimmed)) {
    throw new AppError({
      message:
        "URL must be a public https://github.com/owner/repository or https://github.com/owner/repository/tree/branch URL",
      statusCode: 400,
      code: "INVALID_GITHUB_URL",
    });
  }

  const parsed = new URL(trimmed);
  const segments = parsed.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
  const owner = segments[0]!;
  let repo = segments[1]!;
  if (repo.endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  const requestedBranch =
    segments[2] === "tree" && segments.length >= 4 ? segments.slice(3).join("/") : null;

  return {
    owner,
    repo,
    requestedBranch,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

function assertAllowedGitHubRedirectUrl(rawTargetUrl: string, baseUrl: string): string {
  let resolved: URL;
  try {
    resolved = new URL(rawTargetUrl, baseUrl);
  } catch {
    throw new AppError({
      message: "GitHub archive returned an invalid redirect URL",
      statusCode: 502,
      code: "GITHUB_INVALID_REDIRECT",
    });
  }

  if (resolved.protocol !== "https:") {
    throw new AppError({
      message: "Refused non-HTTPS redirect during GitHub archive download",
      statusCode: 502,
      code: "GITHUB_UNSAFE_REDIRECT",
    });
  }

  if (resolved.username !== "" || resolved.password !== "") {
    throw new AppError({
      message: "Refused redirect URL containing embedded credentials",
      statusCode: 502,
      code: "GITHUB_UNSAFE_REDIRECT",
    });
  }

  if (!ALLOWED_GITHUB_ARCHIVE_HOSTS.has(resolved.hostname.toLowerCase())) {
    throw new AppError({
      message: `Refused redirect to unexpected host: ${resolved.hostname}`,
      statusCode: 502,
      code: "GITHUB_DISALLOWED_HOST",
    });
  }

  return resolved.toString();
}

function mapGitHubHttpFailure(status: number, response: Response, context: string): AppError {
  const rateLimitRemaining = response.headers.get("x-ratelimit-remaining");
  if ((status === 403 || status === 429) && rateLimitRemaining === "0") {
    return new AppError({
      message: "GitHub API rate limit exceeded. Please try again later.",
      statusCode: 429,
      code: "GITHUB_RATE_LIMIT_EXCEEDED",
    });
  }

  if (status === 404) {
    return new AppError({
      message: `${context}: public GitHub repository or branch was not found`,
      statusCode: 404,
      code: "GITHUB_REPOSITORY_NOT_FOUND",
    });
  }

  if (status === 401 || status === 403) {
    return new AppError({
      message: `${context}: repository is private or inaccessible without authentication`,
      statusCode: 403,
      code: "GITHUB_REPOSITORY_INACCESSIBLE",
    });
  }

  return new AppError({
    message: `${context}: GitHub responded with HTTP ${status}`,
    statusCode: 502,
    code: "GITHUB_UPSTREAM_ERROR",
  });
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new AppError({
        message: "GitHub request timed out",
        statusCode: 504,
        code: "GITHUB_TIMEOUT",
      });
    }
    throw new AppError({
      message: `Failed to connect to GitHub: ${error instanceof Error ? error.message : String(error)}`,
      statusCode: 502,
      code: "GITHUB_NETWORK_ERROR",
    });
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export async function fetchPublicGitHubMetadata(
  parsedUrl: ParsedGitHubUrl,
  options: { fetchImpl?: FetchLike; timeoutMs?: number } = {},
): Promise<GitHubImportMetadata> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? env.GITHUB_REQUEST_TIMEOUT_MS;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "RepoSentinel-Ingestor/1.0",
  };

  const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsedUrl.owner)}/${encodeURIComponent(parsedUrl.repo)}`;
  const repoResponse = await fetchWithTimeout(
    fetchImpl,
    repoApiUrl,
    { method: "GET", headers, redirect: "error" },
    timeoutMs,
  );

  if (!repoResponse.ok) {
    throw mapGitHubHttpFailure(
      repoResponse.status,
      repoResponse,
      "GitHub repository lookup failed",
    );
  }

  const rawMetadata: unknown = await repoResponse.json().catch(() => null);
  const metadata = githubRepoApiSchema.safeParse(rawMetadata);
  if (!metadata.success) {
    throw new AppError({
      message: "Unexpected metadata payload received from GitHub",
      statusCode: 502,
      code: "GITHUB_INVALID_RESPONSE",
    });
  }

  if (metadata.data.private) {
    throw new AppError({
      message: "Private GitHub repositories are not supported in this phase",
      statusCode: 403,
      code: "GITHUB_PRIVATE_UNSUPPORTED",
    });
  }

  const resolvedBranch = parsedUrl.requestedBranch ?? metadata.data.default_branch;

  let commitSha: string | null = null;
  const commitApiUrl = `https://api.github.com/repos/${encodeURIComponent(parsedUrl.owner)}/${encodeURIComponent(parsedUrl.repo)}/commits/${encodeURIComponent(resolvedBranch)}`;
  const commitResponse = await fetchWithTimeout(
    fetchImpl,
    commitApiUrl,
    { method: "GET", headers, redirect: "error" },
    timeoutMs,
  );

  if (!commitResponse.ok) {
    if (commitResponse.status === 404 || commitResponse.status === 422) {
      throw new AppError({
        message: `Branch '${resolvedBranch}' was not found in ${metadata.data.full_name}`,
        statusCode: 404,
        code: "GITHUB_BRANCH_NOT_FOUND",
      });
    }
    throw mapGitHubHttpFailure(
      commitResponse.status,
      commitResponse,
      "GitHub branch lookup failed",
    );
  }

  const rawCommit: unknown = await commitResponse.json().catch(() => null);
  const parsedCommit = githubCommitApiSchema.safeParse(rawCommit);
  if (parsedCommit.success) {
    commitSha = parsedCommit.data.sha;
  }

  return {
    owner: parsedUrl.owner,
    repo: parsedUrl.repo,
    fullName: metadata.data.full_name,
    description: metadata.data.description ?? null,
    resolvedBranch,
    commitSha,
    canonicalUrl: parsedUrl.canonicalUrl,
  };
}

export async function downloadPublicGitHubArchive(
  metadata: GitHubImportMetadata,
  destinationZipPath: string,
  options: { fetchImpl?: FetchLike; timeoutMs?: number; maxDownloadBytes?: number } = {},
): Promise<{ downloadedBytes: number }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? env.GITHUB_REQUEST_TIMEOUT_MS;
  const maxDownloadBytes = options.maxDownloadBytes ?? env.MAX_UPLOAD_SIZE_MB * 1024 * 1024;

  let currentUrl = `https://api.github.com/repos/${encodeURIComponent(metadata.owner)}/${encodeURIComponent(metadata.repo)}/zipball/${encodeURIComponent(metadata.resolvedBranch)}`;
  let response: Response | null = null;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    response = await fetchWithTimeout(
      fetchImpl,
      currentUrl,
      {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "RepoSentinel-Ingestor/1.0",
        },
        redirect: "manual",
      },
      timeoutMs,
    );

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new AppError({
          message: "GitHub archive redirect missing Location header",
          statusCode: 502,
          code: "GITHUB_INVALID_REDIRECT",
        });
      }
      if (redirectCount === MAX_REDIRECTS) {
        throw new AppError({
          message: "Exceeded maximum redirect hops while downloading GitHub archive",
          statusCode: 502,
          code: "GITHUB_TOO_MANY_REDIRECTS",
        });
      }
      currentUrl = assertAllowedGitHubRedirectUrl(location, currentUrl);
      continue;
    }

    break;
  }

  if (!response || !response.ok) {
    throw response
      ? mapGitHubHttpFailure(response.status, response, "GitHub archive download failed")
      : new AppError({
          message: "Failed to download GitHub repository archive",
          statusCode: 502,
          code: "GITHUB_DOWNLOAD_FAILED",
        });
  }

  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxDownloadBytes) {
      throw new AppError({
        message: `GitHub archive exceeds maximum allowed size (${Math.round(maxDownloadBytes / (1024 * 1024))} MB)`,
        statusCode: 413,
        code: "ARCHIVE_TOO_LARGE",
      });
    }
  }

  if (!response.body) {
    throw new AppError({
      message: "GitHub archive response contained an empty body",
      statusCode: 502,
      code: "GITHUB_EMPTY_ARCHIVE",
    });
  }

  await fs.mkdir(path.dirname(destinationZipPath), { recursive: true });
  const writeStream = createWriteStream(destinationZipPath);
  const nodeReadable = Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>);

  let downloadedBytes = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      nodeReadable.on("data", (chunk: Buffer) => {
        downloadedBytes += chunk.length;
        if (downloadedBytes > maxDownloadBytes) {
          const limitError = new AppError({
            message: `GitHub archive exceeded maximum allowed download size (${Math.round(maxDownloadBytes / (1024 * 1024))} MB)`,
            statusCode: 413,
            code: "ARCHIVE_TOO_LARGE",
          });
          nodeReadable.destroy(limitError);
          writeStream.destroy(limitError);
          reject(limitError);
        }
      });

      nodeReadable.on("error", reject);
      writeStream.on("error", reject);
      writeStream.on("finish", resolve);

      nodeReadable.pipe(writeStream);
    });

    return { downloadedBytes };
  } catch (error) {
    await fs.rm(destinationZipPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
