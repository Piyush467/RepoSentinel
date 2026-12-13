import type {
  AiHealthSummaryPayload,
  AiOverallStatus,
  AiProviderHealthStatus,
  AiProviderName,
} from "@reposentinel/shared";
import type { z } from "zod";
import { env } from "../../../config/env.js";
import { logger } from "../../../utils/logger.js";
import { createAiProviderRegistry, type AiProviderRegistry } from "../factory/provider-factory.js";
import type {
  AiGenerationRequest,
  AiGenerationResponse,
  AiProvider,
  AiProviderTelemetry,
  AiStructuredGenerationRequest,
  AiStructuredGenerationResponse,
} from "../interfaces/ai-provider.interface.js";
import { AiProviderError } from "../utils/ai-error.js";
import { executeWithBoundedRetry, validateAiRequest, type RetryOptions } from "../utils/retry.js";

export interface AiGenerationServiceOptions {
  providers?: AiProviderRegistry;
  primaryProvider?: AiProviderName;
  fallbackProvider?: AiProviderName;
  fallbackEnabled?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
  sleepFn?: RetryOptions["sleepFn"];
  randomFn?: RetryOptions["randomFn"];
}

export class AiGenerationService {
  private readonly primaryProviderName: AiProviderName;
  private readonly fallbackProviderName: AiProviderName;
  private readonly fallbackEnabled: boolean;
  private readonly providers: AiProviderRegistry;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly sleepFn?: RetryOptions["sleepFn"];
  private readonly randomFn?: RetryOptions["randomFn"];

  constructor(options: AiGenerationServiceOptions = {}) {
    const resolved = createAiProviderRegistry({
      primaryProvider: options.primaryProvider,
      fallbackProvider: options.fallbackProvider,
      fallbackEnabled: options.fallbackEnabled,
    });

    this.providers = options.providers ?? resolved.providers;
    this.primaryProviderName = options.primaryProvider ?? resolved.primaryProviderName;
    this.fallbackProviderName = options.fallbackProvider ?? resolved.fallbackProviderName;
    this.fallbackEnabled = options.fallbackEnabled ?? resolved.fallbackEnabled;
    this.maxRetries = options.maxRetries ?? env.AI_MAX_RETRIES;
    this.baseDelayMs = options.baseDelayMs ?? env.AI_RETRY_BASE_DELAY_MS;
    this.sleepFn = options.sleepFn;
    this.randomFn = options.randomFn;
  }

  private getPrimaryProvider(): AiProvider {
    return this.providers[this.primaryProviderName];
  }

  private getFallbackProvider(): AiProvider | null {
    if (!this.fallbackEnabled || this.fallbackProviderName === this.primaryProviderName) {
      return null;
    }
    return this.providers[this.fallbackProviderName];
  }

  private logTelemetry(telemetry: AiProviderTelemetry, usage: AiGenerationResponse["usage"]): void {
    logger.info("AI generation completed", {
      provider: telemetry.provider,
      model: telemetry.model,
      durationMs: telemetry.durationMs,
      attempts: telemetry.attempts,
      fallbackUsed: telemetry.fallbackUsed,
      ...(telemetry.fallbackFrom ? { fallbackFrom: telemetry.fallbackFrom } : {}),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      ...(telemetry.requestId ? { requestId: telemetry.requestId } : {}),
    });
  }

  private async runWithRetryAndFallback<
    TResponse extends { telemetry: AiProviderTelemetry; usage: AiGenerationResponse["usage"] },
  >(
    request: AiGenerationRequest,
    invokeProvider: (provider: AiProvider) => Promise<TResponse>,
  ): Promise<TResponse> {
    const primary = this.getPrimaryProvider();
    validateAiRequest(request, primary.providerId);

    const retryConfig: RetryOptions = {
      maxRetries: this.maxRetries,
      baseDelayMs: this.baseDelayMs,
      sleepFn: this.sleepFn,
      randomFn: this.randomFn,
    };

    const overallStartMs = Date.now();
    let primaryError: AiProviderError | null = null;

    if (primary.isEnabled() && primary.isConfigured()) {
      try {
        const { result, attempts } = await executeWithBoundedRetry(
          () => invokeProvider(primary),
          retryConfig,
        );
        result.telemetry = {
          ...result.telemetry,
          attempts,
          durationMs: Date.now() - overallStartMs,
          fallbackUsed: false,
        };
        this.logTelemetry(result.telemetry, result.usage);
        return result;
      } catch (err) {
        primaryError =
          err instanceof AiProviderError
            ? err
            : new AiProviderError({
                provider: primary.providerId,
                category: "PROVIDER_ERROR",
                retryable: false,
                fallbackEligible: true,
                message: err instanceof Error ? err.message : String(err),
                cause: err,
              });

        logger.warn("Primary AI provider failed", {
          provider: primary.providerId,
          category: primaryError.category,
          fallbackEligible: primaryError.fallbackEligible,
          error: primaryError.safeMessage,
          ...(request.requestId ? { requestId: request.requestId } : {}),
        });

        if (!primaryError.fallbackEligible) {
          throw primaryError;
        }
      }
    } else {
      primaryError = new AiProviderError({
        provider: primary.providerId,
        category: primary.isEnabled() ? "AUTH_ERROR" : "UNAVAILABLE",
        statusCode: 503,
        retryable: false,
        fallbackEligible: true,
        message: !primary.isEnabled()
          ? `Primary AI provider '${primary.providerId}' is disabled.`
          : `Primary AI provider '${primary.providerId}' is not configured.`,
      });
    }

    const fallback = this.getFallbackProvider();
    if (!fallback || !fallback.isEnabled() || !fallback.isConfigured()) {
      if (!this.fallbackEnabled && primaryError) {
        throw primaryError;
      }
      throw new AiProviderError({
        provider: primary.providerId,
        category: primaryError.category,
        statusCode: primaryError.statusCode === 401 ? 503 : primaryError.statusCode,
        retryable: false,
        fallbackEligible: false,
        message: `${primaryError.safeMessage} No enabled and configured fallback AI provider is available.`,
        cause: primaryError,
      });
    }

    try {
      const { result, attempts } = await executeWithBoundedRetry(
        () => invokeProvider(fallback),
        retryConfig,
      );
      result.telemetry = {
        ...result.telemetry,
        attempts,
        durationMs: Date.now() - overallStartMs,
        fallbackUsed: true,
        fallbackFrom: primary.providerId,
      };
      this.logTelemetry(result.telemetry, result.usage);
      return result;
    } catch (fallbackErr) {
      const normalizedFallback =
        fallbackErr instanceof AiProviderError
          ? fallbackErr
          : new AiProviderError({
              provider: fallback.providerId,
              category: "PROVIDER_ERROR",
              retryable: false,
              fallbackEligible: false,
              message: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
              cause: fallbackErr,
            });

      logger.error("Fallback AI provider failed", {
        primaryProvider: primary.providerId,
        fallbackProvider: fallback.providerId,
        primaryError: primaryError.safeMessage,
        fallbackError: normalizedFallback.safeMessage,
        ...(request.requestId ? { requestId: request.requestId } : {}),
      });

      throw new AiProviderError({
        provider: fallback.providerId,
        category: normalizedFallback.category,
        statusCode: 503,
        retryable: false,
        fallbackEligible: false,
        message: `All AI providers failed. Primary (${primary.providerId}): ${primaryError.safeMessage} Fallback (${fallback.providerId}): ${normalizedFallback.safeMessage}`,
        cause: normalizedFallback,
      });
    }
  }

  public async generate(request: AiGenerationRequest): Promise<AiGenerationResponse> {
    return this.runWithRetryAndFallback(request, (provider) => provider.generate(request));
  }

  public async generateStructured<TSchema extends z.ZodTypeAny>(
    request: AiStructuredGenerationRequest<TSchema>,
  ): Promise<AiStructuredGenerationResponse<z.infer<TSchema>>> {
    return this.runWithRetryAndFallback(request, (provider) =>
      provider.generateStructured(request),
    );
  }

  public async checkHealth(): Promise<AiHealthSummaryPayload> {
    const checkedAt = new Date().toISOString();
    const providerList: AiProviderName[] = ["gemini", "ollama"];

    const statuses = await Promise.all(
      providerList.map(async (name): Promise<AiProviderHealthStatus> => {
        const health = await this.providers[name].healthCheck();
        const role =
          name === this.primaryProviderName
            ? "primary"
            : this.fallbackEnabled && name === this.fallbackProviderName
              ? "fallback"
              : "secondary";
        return { ...health, role };
      }),
    );

    const primaryHealth = statuses.find((s) => s.provider === this.primaryProviderName);
    const fallbackHealth = this.fallbackEnabled
      ? statuses.find((s) => s.provider === this.fallbackProviderName)
      : undefined;

    let overallStatus: AiOverallStatus = "unavailable";
    if (primaryHealth?.status === "healthy") {
      overallStatus = "ready";
    } else if (fallbackHealth?.status === "healthy") {
      overallStatus = "degraded";
    }

    return {
      primaryProvider: this.primaryProviderName,
      fallbackProvider: this.fallbackProviderName,
      fallbackEnabled: this.fallbackEnabled,
      overallStatus,
      providers: statuses,
      checkedAt,
    };
  }
}

let sharedAiGenerationService: AiGenerationService | null = null;

export function getSharedAiGenerationService(): AiGenerationService {
  if (!sharedAiGenerationService) {
    sharedAiGenerationService = new AiGenerationService();
  }
  return sharedAiGenerationService;
}
