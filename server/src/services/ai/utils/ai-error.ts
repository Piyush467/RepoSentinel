import type { AiProviderName } from "@reposentinel/shared";

export type AiErrorCategory =
  | "AUTH_ERROR"
  | "INVALID_REQUEST"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "MODEL_MISSING"
  | "MALFORMED_OUTPUT"
  | "UNSUPPORTED"
  | "PROVIDER_ERROR";

export function scrubSensitiveSecrets(rawMessage: string, secretsToScrub: string[] = []): string {
  let sanitized = rawMessage;

  for (const secret of secretsToScrub) {
    const trimmed = secret.trim();
    if (trimmed.length >= 6) {
      sanitized = sanitized.split(trimmed).join("[REDACTED_KEY]");
    }
  }

  return sanitized
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]")
    .replace(/\bAQ\.[0-9A-Za-z_.-]{16,}/g, "[REDACTED_KEY]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED_TOKEN]")
    .replace(/(x-goog-api-key\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED_KEY]")
    .replace(/([?&](?:key|api_key|apiKey)=)[^&\s]+/gi, "$1[REDACTED_KEY]");
}

export function sanitizeSensitiveErrorText(
  rawMessage: string,
  secretsToScrub: string[] = [],
): string {
  return scrubSensitiveSecrets(rawMessage, secretsToScrub).slice(0, 500);
}

export class AiProviderError extends Error {
  public readonly provider: AiProviderName;
  public readonly category: AiErrorCategory;
  public readonly statusCode: number;
  public readonly retryable: boolean;
  public readonly fallbackEligible: boolean;
  public readonly safeMessage: string;

  constructor(options: {
    provider: AiProviderName;
    category: AiErrorCategory;
    message: string;
    statusCode?: number;
    retryable?: boolean;
    fallbackEligible?: boolean;
    secretsToScrub?: string[];
    cause?: unknown;
  }) {
    const safeMessage = sanitizeSensitiveErrorText(options.message, options.secretsToScrub);
    super(safeMessage, { cause: options.cause });
    this.name = "AiProviderError";
    this.provider = options.provider;
    this.category = options.category;
    this.statusCode = options.statusCode ?? 502;
    this.retryable = options.retryable ?? false;
    this.fallbackEligible = options.fallbackEligible ?? false;
    this.safeMessage = safeMessage;
    Object.setPrototypeOf(this, AiProviderError.prototype);
  }
}

export function isAbortOrTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; code?: unknown; message?: unknown };
  if (err.name === "TimeoutError" || err.name === "AbortError") return true;
  if (err.code === "ETIMEDOUT" || err.code === "UND_ERR_CONNECT_TIMEOUT") return true;
  const msg = typeof err.message === "string" ? err.message.toLowerCase() : "";
  return msg.includes("timed out") || msg.includes("timeout") || msg.includes("aborted");
}

function extractNumericStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { status?: unknown; statusCode?: unknown };
  if (typeof record.status === "number") return record.status;
  if (typeof record.statusCode === "number") return record.statusCode;
  return null;
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Unknown AI provider error";
}

export function classifyGeminiError(
  error: unknown,
  options: { model: string; secretsToScrub?: string[] },
): AiProviderError {
  if (error instanceof AiProviderError) {
    return error;
  }

  const rawMessage = extractErrorMessage(error);
  const lower = rawMessage.toLowerCase();
  const status = extractNumericStatus(error);
  const secrets = options.secretsToScrub ?? [];

  if (isAbortOrTimeoutError(error)) {
    return new AiProviderError({
      provider: "gemini",
      category: "TIMEOUT",
      statusCode: 504,
      retryable: true,
      fallbackEligible: true,
      message: `Gemini request timed out for model '${options.model}'`,
      secretsToScrub: secrets,
      cause: error,
    });
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api key") ||
    lower.includes("permission_denied") ||
    lower.includes("unauthenticated") ||
    lower.includes("invalid credentials")
  ) {
    return new AiProviderError({
      provider: "gemini",
      category: "AUTH_ERROR",
      statusCode: status ?? 401,
      retryable: false,
      fallbackEligible: false,
      message: "Gemini authentication failed; verify GEMINI_API_KEY configuration.",
      secretsToScrub: secrets,
      cause: error,
    });
  }

  if (status === 429 || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
    const isQuotaExhausted =
      lower.includes("quota") ||
      lower.includes("billing") ||
      lower.includes("exceeded your current quota") ||
      lower.includes("daily limit");

    return new AiProviderError({
      provider: "gemini",
      category: isQuotaExhausted ? "QUOTA_EXHAUSTED" : "RATE_LIMITED",
      statusCode: 429,
      retryable: !isQuotaExhausted,
      fallbackEligible: true,
      message: isQuotaExhausted
        ? `Gemini API quota exhausted for model '${options.model}'.`
        : `Gemini API rate limit reached for model '${options.model}'.`,
      secretsToScrub: secrets,
      cause: error,
    });
  }

  if (status === 404 || (lower.includes("model") && lower.includes("not found"))) {
    return new AiProviderError({
      provider: "gemini",
      category: "MODEL_MISSING",
      statusCode: 404,
      retryable: false,
      fallbackEligible: true,
      message: `Configured Gemini model '${options.model}' was not found or is unavailable.`,
      secretsToScrub: secrets,
      cause: error,
    });
  }

  if (status === 400 || lower.includes("invalid_argument") || lower.includes("invalid argument")) {
    return new AiProviderError({
      provider: "gemini",
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: `Gemini rejected request as invalid: ${rawMessage}`,
      secretsToScrub: secrets,
      cause: error,
    });
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes("unavailable") ||
    lower.includes("econnreset") ||
    lower.includes("econnrefused") ||
    lower.includes("enotfound") ||
    lower.includes("fetch failed")
  ) {
    return new AiProviderError({
      provider: "gemini",
      category: "UNAVAILABLE",
      statusCode: status ?? 503,
      retryable: true,
      fallbackEligible: true,
      message: `Gemini service temporarily unavailable (${status ?? "network error"}).`,
      secretsToScrub: secrets,
      cause: error,
    });
  }

  return new AiProviderError({
    provider: "gemini",
    category: "PROVIDER_ERROR",
    statusCode: status ?? 502,
    retryable: true,
    fallbackEligible: true,
    message: `Gemini provider error: ${rawMessage}`,
    secretsToScrub: secrets,
    cause: error,
  });
}

export function classifyOllamaError(error: unknown, options: { model: string }): AiProviderError {
  if (error instanceof AiProviderError) {
    return error;
  }

  const rawMessage = extractErrorMessage(error);
  const lower = rawMessage.toLowerCase();
  const status = extractNumericStatus(error);

  if (isAbortOrTimeoutError(error)) {
    return new AiProviderError({
      provider: "ollama",
      category: "TIMEOUT",
      statusCode: 504,
      retryable: true,
      fallbackEligible: true,
      message: `Ollama request timed out for model '${options.model}'.`,
      cause: error,
    });
  }

  if (status === 404 || lower.includes("not found") || lower.includes("pull")) {
    return new AiProviderError({
      provider: "ollama",
      category: "MODEL_MISSING",
      statusCode: 404,
      retryable: false,
      fallbackEligible: true,
      message: `Ollama model '${options.model}' is not installed locally.`,
      cause: error,
    });
  }

  if (status === 400) {
    return new AiProviderError({
      provider: "ollama",
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: `Ollama rejected request as invalid: ${rawMessage}`,
      cause: error,
    });
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    lower.includes("econnrefused") ||
    lower.includes("fetch failed") ||
    lower.includes("connect")
  ) {
    return new AiProviderError({
      provider: "ollama",
      category: "UNAVAILABLE",
      statusCode: status ?? 503,
      retryable: true,
      fallbackEligible: true,
      message: `Ollama server is unreachable or unavailable.`,
      cause: error,
    });
  }

  return new AiProviderError({
    provider: "ollama",
    category: "PROVIDER_ERROR",
    statusCode: status ?? 502,
    retryable: true,
    fallbackEligible: true,
    message: `Ollama provider error: ${rawMessage}`,
    cause: error,
  });
}
