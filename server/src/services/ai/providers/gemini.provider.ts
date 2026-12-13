import {
  GoogleGenAI,
  type GenerateContentConfig,
  type GenerateContentResponse,
} from "@google/genai";
import type { AiProviderHealthStatus } from "@reposentinel/shared";
import type { z } from "zod";
import { env } from "../../../config/env.js";
import type {
  AiGenerationRequest,
  AiGenerationResponse,
  AiProvider,
  AiStructuredGenerationRequest,
  AiStructuredGenerationResponse,
} from "../interfaces/ai-provider.interface.js";
import { AiProviderError, classifyGeminiError } from "../utils/ai-error.js";
import { validateAiRequest, withAbortTimeout } from "../utils/retry.js";
import {
  parseAndValidateStructuredOutput,
  zodSchemaToJsonSchema,
} from "../utils/structured-output.js";
import { normalizeGeminiTokenUsage } from "../utils/token-usage.js";

export interface GeminiSdkClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      config?: GenerateContentConfig;
    }) => Promise<GenerateContentResponse>;
    get: (params: { model: string }) => Promise<{ name?: string }>;
  };
}

export interface GeminiProviderOptions {
  apiKey?: string;
  modelName?: string;
  timeoutMs?: number;
  clientFactory?: (apiKey: string, timeoutMs: number) => GeminiSdkClient;
}

function defaultClientFactory(apiKey: string, timeoutMs: number): GeminiSdkClient {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { timeout: timeoutMs },
  }) as unknown as GeminiSdkClient;
}

export class GeminiProvider implements AiProvider {
  public readonly providerId = "gemini" as const;

  private readonly apiKey: string;
  private readonly modelName: string;
  private readonly timeoutMs: number;
  private readonly clientFactory: (apiKey: string, timeoutMs: number) => GeminiSdkClient;
  private cachedClient: GeminiSdkClient | null = null;

  constructor(options: GeminiProviderOptions = {}) {
    this.apiKey = (options.apiKey ?? env.GEMINI_API_KEY).trim();
    this.modelName = (options.modelName ?? env.GEMINI_MODEL).trim();
    this.timeoutMs = options.timeoutMs ?? env.GEMINI_TIMEOUT_MS;
    this.clientFactory = options.clientFactory ?? defaultClientFactory;
  }

  public isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  public isEnabled(): boolean {
    return true;
  }

  public getModelName(): string {
    return this.modelName;
  }

  private getClient(timeoutMs: number): GeminiSdkClient {
    if (!this.isConfigured()) {
      throw new AiProviderError({
        provider: "gemini",
        category: "AUTH_ERROR",
        statusCode: 401,
        retryable: false,
        fallbackEligible: true,
        message: "Gemini API key is not configured.",
      });
    }
    if (!this.cachedClient) {
      this.cachedClient = this.clientFactory(this.apiKey, timeoutMs);
    }
    return this.cachedClient;
  }

  private async executeGenerate(
    request: AiGenerationRequest,
    responseJsonSchema?: Record<string, unknown>,
  ): Promise<AiGenerationResponse> {
    const startMs = Date.now();
    const model = request.model?.trim() || this.modelName;
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const { messages, systemInstruction } = validateAiRequest(request, "gemini");

    if (!this.isConfigured()) {
      throw new AiProviderError({
        provider: "gemini",
        category: "AUTH_ERROR",
        statusCode: 401,
        retryable: false,
        fallbackEligible: true,
        message: "Gemini API key is not configured.",
      });
    }

    const contents = messages.map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    }));

    const client = this.getClient(timeoutMs);

    try {
      const response = await withAbortTimeout(timeoutMs, (abortSignal) => {
        const config: GenerateContentConfig = {
          abortSignal,
          httpOptions: { timeout: timeoutMs },
          ...(systemInstruction ? { systemInstruction } : {}),
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
          ...(request.maxTokens !== undefined ? { maxOutputTokens: request.maxTokens } : {}),
          ...(request.stopSequences && request.stopSequences.length > 0
            ? { stopSequences: request.stopSequences }
            : {}),
          ...(responseJsonSchema
            ? {
                responseMimeType: "application/json",
                responseJsonSchema,
              }
            : {}),
        };

        return client.models.generateContent({
          model,
          contents,
          config,
        });
      });

      const text = response.text ?? "";
      if (!text.trim()) {
        throw new AiProviderError({
          provider: "gemini",
          category: "MALFORMED_OUTPUT",
          statusCode: 502,
          retryable: false,
          fallbackEligible: false,
          message: `Gemini model '${model}' returned an empty text response.`,
        });
      }

      const finishReason = response.candidates?.[0]?.finishReason
        ? String(response.candidates[0].finishReason)
        : null;

      return {
        text,
        usage: normalizeGeminiTokenUsage(response.usageMetadata),
        telemetry: {
          provider: "gemini",
          model: response.modelVersion || model,
          durationMs: Date.now() - startMs,
          attempts: 1,
          fallbackUsed: false,
          finishReason,
          requestId: request.requestId,
        },
      };
    } catch (error) {
      throw classifyGeminiError(error, {
        model,
        secretsToScrub: [this.apiKey],
      });
    }
  }

  public async generate(request: AiGenerationRequest): Promise<AiGenerationResponse> {
    return this.executeGenerate(request);
  }

  public async generateStructured<TSchema extends z.ZodTypeAny>(
    request: AiStructuredGenerationRequest<TSchema>,
  ): Promise<AiStructuredGenerationResponse<z.infer<TSchema>>> {
    const jsonSchema = zodSchemaToJsonSchema(request.schema);
    const baseResponse = await this.executeGenerate(request, jsonSchema);
    const data = parseAndValidateStructuredOutput({
      rawText: baseResponse.text,
      schema: request.schema,
      provider: "gemini",
      model: baseResponse.telemetry.model,
    });

    return {
      data,
      rawText: baseResponse.text,
      usage: baseResponse.usage,
      telemetry: baseResponse.telemetry,
    };
  }

  public async healthCheck(): Promise<AiProviderHealthStatus> {
    const checkedAt = new Date().toISOString();

    if (!this.isConfigured()) {
      return {
        provider: "gemini",
        role: "secondary",
        configured: false,
        enabled: true,
        reachable: false,
        modelAvailable: false,
        modelName: this.modelName,
        status: "unconfigured",
        latencyMs: null,
        message: "GEMINI_API_KEY is not set.",
        checkedAt,
      };
    }

    const startMs = Date.now();
    try {
      const client = this.getClient(this.timeoutMs);
      await withAbortTimeout(Math.min(this.timeoutMs, 10_000), () =>
        client.models.get({ model: this.modelName }),
      );

      return {
        provider: "gemini",
        role: "secondary",
        configured: true,
        enabled: true,
        reachable: true,
        modelAvailable: true,
        modelName: this.modelName,
        status: "healthy",
        latencyMs: Date.now() - startMs,
        message: `Gemini API reachable and model '${this.modelName}' is available.`,
        checkedAt,
      };
    } catch (error) {
      const classified = classifyGeminiError(error, {
        model: this.modelName,
        secretsToScrub: [this.apiKey],
      });

      const isReachableButModelMissing = classified.category === "MODEL_MISSING";
      return {
        provider: "gemini",
        role: "secondary",
        configured: true,
        enabled: true,
        reachable: isReachableButModelMissing,
        modelAvailable: false,
        modelName: this.modelName,
        status: classified.category === "RATE_LIMITED" ? "degraded" : "unavailable",
        latencyMs: Date.now() - startMs,
        message: classified.safeMessage,
        checkedAt,
      };
    }
  }
}
