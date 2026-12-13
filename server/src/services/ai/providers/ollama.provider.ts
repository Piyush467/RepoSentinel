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
import { AiProviderError, classifyOllamaError } from "../utils/ai-error.js";
import { validateAiRequest, withAbortTimeout } from "../utils/retry.js";
import {
  parseAndValidateStructuredOutput,
  zodSchemaToJsonSchema,
} from "../utils/structured-output.js";
import { normalizeOllamaTokenUsage } from "../utils/token-usage.js";

export interface OllamaProviderOptions {
  enabled?: boolean;
  baseUrl?: string;
  modelName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OllamaTagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
  }>;
}

interface OllamaChatResponse {
  model?: string;
  done?: boolean;
  done_reason?: string;
  message?: {
    role?: string;
    content?: string;
  };
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

function modelMatchesConfigured(availableName: string, configuredName: string): boolean {
  const normAvailable = availableName.trim().toLowerCase();
  const normConfigured = configuredName.trim().toLowerCase();
  if (normAvailable === normConfigured) return true;
  if (!normConfigured.includes(":") && normAvailable === `${normConfigured}:latest`) return true;
  if (!normAvailable.includes(":") && `${normAvailable}:latest` === normConfigured) return true;
  return false;
}

export class OllamaProvider implements AiProvider {
  public readonly providerId = "ollama" as const;

  private readonly enabled: boolean;
  private readonly baseUrl: string;
  private readonly modelName: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OllamaProviderOptions = {}) {
    this.enabled = options.enabled ?? env.OLLAMA_ENABLED;
    this.baseUrl = (options.baseUrl ?? env.OLLAMA_BASE_URL ?? "http://localhost:11434").replace(
      /\/+$/,
      "",
    );
    this.modelName = (options.modelName ?? env.OLLAMA_MODEL).trim();
    this.timeoutMs = options.timeoutMs ?? env.OLLAMA_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return this.baseUrl.length > 0 && this.modelName.length > 0;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getModelName(): string {
    return this.modelName;
  }

  private async executeChat(
    request: AiGenerationRequest,
    formatSchema?: Record<string, unknown>,
  ): Promise<AiGenerationResponse> {
    if (!this.enabled) {
      throw new AiProviderError({
        provider: "ollama",
        category: "UNAVAILABLE",
        statusCode: 503,
        retryable: false,
        fallbackEligible: false,
        message: "Ollama local inference is disabled (OLLAMA_ENABLED=false).",
      });
    }

    const startMs = Date.now();
    const model = request.model?.trim() || this.modelName;
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const { messages, systemInstruction } = validateAiRequest(request, "ollama");

    const chatMessages = [
      ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const chatOptions: Record<string, unknown> = {};
    if (request.temperature !== undefined) {
      chatOptions.temperature = request.temperature;
    } else if (formatSchema) {
      chatOptions.temperature = 0;
    }
    if (request.maxTokens !== undefined) {
      chatOptions.num_predict = request.maxTokens;
    }
    if (request.stopSequences && request.stopSequences.length > 0) {
      chatOptions.stop = request.stopSequences;
    }

    const bodyPayload: Record<string, unknown> = {
      model,
      messages: chatMessages,
      stream: false,
      ...(Object.keys(chatOptions).length > 0 ? { options: chatOptions } : {}),
      ...(formatSchema ? { format: formatSchema } : {}),
    };

    try {
      const response = await withAbortTimeout(timeoutMs, (signal) =>
        this.fetchImpl(`${this.baseUrl}/api/chat`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(bodyPayload),
          signal,
        }),
      );

      const rawJson = (await response.json().catch(() => null)) as OllamaChatResponse | null;

      if (!response.ok) {
        const errMessage = rawJson?.error || `HTTP ${response.status} from Ollama /api/chat`;
        const err = new Error(errMessage) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }

      if (rawJson?.error) {
        throw new Error(rawJson.error);
      }

      const content = rawJson?.message?.content ?? "";
      if (!content.trim()) {
        throw new AiProviderError({
          provider: "ollama",
          category: "MALFORMED_OUTPUT",
          statusCode: 502,
          retryable: false,
          fallbackEligible: false,
          message: `Ollama model '${model}' returned an empty response.`,
        });
      }

      return {
        text: content,
        usage: normalizeOllamaTokenUsage(rawJson ?? undefined),
        telemetry: {
          provider: "ollama",
          model: rawJson?.model || model,
          durationMs: Date.now() - startMs,
          attempts: 1,
          fallbackUsed: false,
          finishReason: rawJson?.done_reason ?? (rawJson?.done ? "stop" : null),
          requestId: request.requestId,
        },
      };
    } catch (error) {
      throw classifyOllamaError(error, { model });
    }
  }

  public async generate(request: AiGenerationRequest): Promise<AiGenerationResponse> {
    return this.executeChat(request);
  }

  public async generateStructured<TSchema extends z.ZodTypeAny>(
    request: AiStructuredGenerationRequest<TSchema>,
  ): Promise<AiStructuredGenerationResponse<z.infer<TSchema>>> {
    const formatSchema = zodSchemaToJsonSchema(request.schema);
    const baseResponse = await this.executeChat(request, formatSchema);
    const data = parseAndValidateStructuredOutput({
      rawText: baseResponse.text,
      schema: request.schema,
      provider: "ollama",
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

    if (!this.enabled) {
      return {
        provider: "ollama",
        role: "secondary",
        configured: this.isConfigured(),
        enabled: false,
        reachable: false,
        modelAvailable: false,
        modelName: this.modelName,
        status: "disabled",
        latencyMs: null,
        message: "Ollama local fallback is disabled (OLLAMA_ENABLED=false).",
        checkedAt,
      };
    }

    const startMs = Date.now();
    try {
      const response = await withAbortTimeout(Math.min(this.timeoutMs, 5000), (signal) =>
        this.fetchImpl(`${this.baseUrl}/api/tags`, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal,
        }),
      );

      if (!response.ok) {
        return {
          provider: "ollama",
          role: "secondary",
          configured: this.isConfigured(),
          enabled: true,
          reachable: false,
          modelAvailable: false,
          modelName: this.modelName,
          status: "unavailable",
          latencyMs: Date.now() - startMs,
          message: `Ollama health check returned HTTP ${response.status}.`,
          checkedAt,
        };
      }

      const payload = (await response.json().catch(() => ({}))) as OllamaTagsResponse;
      const models = Array.isArray(payload.models) ? payload.models : [];
      const modelInstalled = models.some((m) =>
        modelMatchesConfigured(m.name || m.model || "", this.modelName),
      );

      if (!modelInstalled) {
        return {
          provider: "ollama",
          role: "secondary",
          configured: this.isConfigured(),
          enabled: true,
          reachable: true,
          modelAvailable: false,
          modelName: this.modelName,
          status: "unavailable",
          latencyMs: Date.now() - startMs,
          message: `Ollama server is reachable, but model '${this.modelName}' is not installed locally.`,
          checkedAt,
        };
      }

      return {
        provider: "ollama",
        role: "secondary",
        configured: this.isConfigured(),
        enabled: true,
        reachable: true,
        modelAvailable: true,
        modelName: this.modelName,
        status: "healthy",
        latencyMs: Date.now() - startMs,
        message: `Ollama server reachable and model '${this.modelName}' is available.`,
        checkedAt,
      };
    } catch (error) {
      const classified = classifyOllamaError(error, { model: this.modelName });
      return {
        provider: "ollama",
        role: "secondary",
        configured: this.isConfigured(),
        enabled: true,
        reachable: false,
        modelAvailable: false,
        modelName: this.modelName,
        status: "unavailable",
        latencyMs: Date.now() - startMs,
        message: classified.safeMessage,
        checkedAt,
      };
    }
  }
}
