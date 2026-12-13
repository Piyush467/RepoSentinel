import type { AiProviderHealthStatus, AiProviderName } from "@reposentinel/shared";
import type { z } from "zod";

export type AiMessageRole = "system" | "user" | "assistant";

export interface AiChatMessage {
  role: AiMessageRole;
  content: string;
}

export interface AiGenerationRequest {
  prompt?: string;
  messages?: AiChatMessage[];
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  stopSequences?: string[];
  timeoutMs?: number;
  model?: string;
  requestId?: string;
}

export interface AiStructuredGenerationRequest<
  TSchema extends z.ZodTypeAny,
> extends AiGenerationRequest {
  schema: TSchema;
  schemaName?: string;
}

export interface AiTokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cachedTokens?: number | null;
  reasoningTokens?: number | null;
}

export interface AiProviderTelemetry {
  provider: AiProviderName;
  model: string;
  durationMs: number;
  attempts: number;
  fallbackUsed: boolean;
  fallbackFrom?: AiProviderName;
  finishReason?: string | null;
  requestId?: string;
}

export interface AiGenerationResponse {
  text: string;
  usage: AiTokenUsage;
  telemetry: AiProviderTelemetry;
}

export interface AiStructuredGenerationResponse<TData> {
  data: TData;
  rawText: string;
  usage: AiTokenUsage;
  telemetry: AiProviderTelemetry;
}

export interface AiProvider {
  readonly providerId: AiProviderName;
  isConfigured(): boolean;
  isEnabled(): boolean;
  getModelName(): string;
  generate(request: AiGenerationRequest): Promise<AiGenerationResponse>;
  generateStructured<TSchema extends z.ZodTypeAny>(
    request: AiStructuredGenerationRequest<TSchema>,
  ): Promise<AiStructuredGenerationResponse<z.infer<TSchema>>>;
  healthCheck(): Promise<AiProviderHealthStatus>;
}
