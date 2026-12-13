import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { redactGitHubSecrets } from "./token-crypto.service.js";

const ALLOWED_GITHUB_API_HOSTS = new Set(["api.github.com", "github.com"]);
const MAX_TRANSIENT_RETRIES = 2;

export interface GitHubRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  token?: string;
  tokenScheme?: "Bearer" | "token";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  maxRetries?: number;
  fetchImpl?: FetchLike;
  retryDelayMs?: (attempt: number, retryAfterMs: number | null) => Promise<void>;
}

export function assertSafeGitHubUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError({
      message: "Invalid GitHub URL",
      statusCode: 400,
      code: "GITHUB_INVALID_URL",
    });
  }

  if (parsed.protocol !== "https:") {
    throw new AppError({
      message: "Only HTTPS GitHub endpoints are permitted",
      statusCode: 400,
      code: "GITHUB_UNSAFE_PROTOCOL",
    });
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new AppError({
      message: "Embedded credentials in GitHub URLs are not permitted",
      statusCode: 400,
      code: "GITHUB_UNSAFE_URL",
    });
  }

  if (!ALLOWED_GITHUB_API_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new AppError({
      message: `Refused non-allowlisted GitHub host: ${parsed.hostname}`,
      statusCode: 403,
      code: "GITHUB_DISALLOWED_HOST",
    });
  }

  return parsed;
}

function parseRetryAfterMs(response: Response): number | null {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number.parseInt(retryAfter, 10);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, 5000);
    }
  }

  const resetEpoch = response.headers.get("x-ratelimit-reset");
  const remaining = response.headers.get("x-ratelimit-remaining");
  if ((response.status === 403 || response.status === 429) && remaining === "0" && resetEpoch) {
    const resetMs = Number.parseInt(resetEpoch, 10) * 1000 - Date.now();
    if (Number.isFinite(resetMs) && resetMs > 0) {
      return Math.min(resetMs, 5000);
    }
  }

  return null;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      throw new AppError({
        message: `GitHub response exceeded allowed byte budget (${maxBytes} bytes)`,
        statusCode: 502,
        code: "GITHUB_RESPONSE_TOO_LARGE",
      });
    }
  }

  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new AppError({
      message: `GitHub response body exceeded allowed byte budget (${maxBytes} bytes)`,
      statusCode: 502,
      code: "GITHUB_RESPONSE_TOO_LARGE",
    });
  }
  return text;
}

function mapGitHubError(status: number, bodyText: string, response: Response): AppError {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const retryAfterHeader = response.headers.get("retry-after");
  let upstreamMessage = `GitHub API returned HTTP ${status}`;
  try {
    const parsed = JSON.parse(bodyText) as { message?: unknown };
    if (typeof parsed.message === "string" && parsed.message.trim().length > 0) {
      upstreamMessage = redactGitHubSecrets(parsed.message.trim().slice(0, 300));
    }
  } catch {
    // non-JSON response
  }

  if (status === 429 || (status === 403 && (remaining === "0" || retryAfterHeader !== null))) {
    const retryAfterSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;
    return new AppError({
      message: `GitHub API rate limit exceeded: ${upstreamMessage}`,
      statusCode: 429,
      code: "GITHUB_RATE_LIMIT_EXCEEDED",
      details:
        retryAfterSec && Number.isFinite(retryAfterSec)
          ? [{ field: "retryAfterSeconds", message: String(retryAfterSec) }]
          : undefined,
    });
  }

  if (status === 401) {
    return new AppError({
      message: "GitHub authentication failed or token expired. Reconnect GitHub and retry.",
      statusCode: 401,
      code: "GITHUB_UNAUTHORIZED",
    });
  }

  if (status === 403) {
    return new AppError({
      message: `GitHub permission denied: ${upstreamMessage}`,
      statusCode: 403,
      code: "GITHUB_FORBIDDEN",
    });
  }

  if (status === 404) {
    return new AppError({
      message: `GitHub resource was not found: ${upstreamMessage}`,
      statusCode: 404,
      code: "GITHUB_NOT_FOUND",
    });
  }

  if (status === 422) {
    return new AppError({
      message: `GitHub rejected the request payload: ${upstreamMessage}`,
      statusCode: 422,
      code: "GITHUB_UNPROCESSABLE_ENTITY",
    });
  }

  return new AppError({
    message: upstreamMessage,
    statusCode: status >= 500 ? 502 : status,
    code: "GITHUB_API_ERROR",
  });
}

async function defaultSleep(attempt: number, retryAfterMs: number | null): Promise<void> {
  const backoffMs = retryAfterMs ?? Math.min(400 * 2 ** attempt, 2500);
  await new Promise((resolve) => setTimeout(resolve, backoffMs));
}

export async function githubRequestJson<T = unknown>(
  rawUrl: string,
  options: GitHubRequestOptions = {},
): Promise<{ data: T; status: number; headers: Headers }> {
  const safeUrl = assertSafeGitHubUrl(rawUrl);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? env.GITHUB_REQUEST_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? env.GITHUB_MAX_RESPONSE_BYTES;
  const method = options.method ?? "GET";
  const maxRetries = options.maxRetries ?? (method === "GET" ? MAX_TRANSIENT_RETRIES : 1);
  const sleepFn = options.retryDelayMs ?? defaultSleep;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "RepoSentinel-GitHub/1.0",
    "X-GitHub-Api-Version": "2022-11-28",
    ...options.headers,
  };

  if (options.token) {
    headers.Authorization = `${options.tokenScheme ?? "Bearer"} ${options.token}`;
  }

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    bodyStr = JSON.stringify(options.body);
    headers["Content-Type"] = headers["Content-Type"] ?? "application/json";
  }

  let lastError: AppError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(safeUrl.toString(), {
        method,
        headers,
        body: bodyStr,
        redirect: "error",
        signal: controller.signal,
      });

      const responseText = await readBoundedText(response, maxBytes);

      if (response.ok) {
        if (!responseText) {
          return { data: {} as T, status: response.status, headers: response.headers };
        }
        try {
          const parsed = JSON.parse(responseText) as T;
          return { data: parsed, status: response.status, headers: response.headers };
        } catch {
          throw new AppError({
            message: "GitHub API returned malformed JSON response",
            statusCode: 502,
            code: "GITHUB_MALFORMED_RESPONSE",
          });
        }
      }

      const retryAfterMs = parseRetryAfterMs(response);
      const isTransient =
        response.status >= 500 ||
        response.status === 429 ||
        (response.status === 403 && retryAfterMs !== null);

      const mapped = mapGitHubError(response.status, responseText, response);
      if (!isTransient || attempt >= maxRetries) {
        throw mapped;
      }

      lastError = mapped;
      await sleepFn(attempt, retryAfterMs);
    } catch (error) {
      if (error instanceof AppError) {
        if (
          error.code === "GITHUB_RESPONSE_TOO_LARGE" ||
          error.code === "GITHUB_MALFORMED_RESPONSE" ||
          error.code === "GITHUB_UNAUTHORIZED" ||
          error.code === "GITHUB_FORBIDDEN" ||
          error.code === "GITHUB_NOT_FOUND" ||
          error.code === "GITHUB_UNPROCESSABLE_ENTITY" ||
          attempt >= maxRetries
        ) {
          throw error;
        }
        lastError = error;
        await sleepFn(attempt, null);
        continue;
      }

      if (error instanceof Error && error.name === "AbortError") {
        const timeoutErr = new AppError({
          message: `GitHub API request timed out after ${timeoutMs}ms`,
          statusCode: 504,
          code: "GITHUB_TIMEOUT",
        });
        if (attempt >= maxRetries) throw timeoutErr;
        lastError = timeoutErr;
        await sleepFn(attempt, null);
        continue;
      }

      const networkErr = new AppError({
        message: `GitHub API network error: ${error instanceof Error ? redactGitHubSecrets(error.message) : "Unknown error"}`,
        statusCode: 502,
        code: "GITHUB_NETWORK_ERROR",
      });
      if (attempt >= maxRetries) throw networkErr;
      lastError = networkErr;
      await sleepFn(attempt, null);
    } finally {
      clearTimeout(timeoutHandle);
    }
  }

  throw (
    lastError ??
    new AppError({
      message: "GitHub API request failed",
      statusCode: 502,
      code: "GITHUB_API_ERROR",
    })
  );
}
