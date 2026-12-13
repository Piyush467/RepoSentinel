import type { AiTokenUsage } from "../interfaces/ai-provider.interface.js";

export function emptyTokenUsage(): AiTokenUsage {
  return {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
  };
}

function toFiniteNonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : null;
}

export function normalizeGeminiTokenUsage(usageMetadata?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
  cachedContentTokenCount?: number;
  thoughtsTokenCount?: number;
}): AiTokenUsage {
  if (!usageMetadata) {
    return emptyTokenUsage();
  }

  const inputTokens = toFiniteNonNegativeInt(usageMetadata.promptTokenCount);
  const outputTokens = toFiniteNonNegativeInt(usageMetadata.candidatesTokenCount);
  const explicitTotal = toFiniteNonNegativeInt(usageMetadata.totalTokenCount);
  const cachedTokens = toFiniteNonNegativeInt(usageMetadata.cachedContentTokenCount);
  const reasoningTokens = toFiniteNonNegativeInt(usageMetadata.thoughtsTokenCount);

  return {
    inputTokens,
    outputTokens,
    totalTokens: explicitTotal,
    ...(cachedTokens !== null ? { cachedTokens } : {}),
    ...(reasoningTokens !== null ? { reasoningTokens } : {}),
  };
}

export function normalizeOllamaTokenUsage(payload?: {
  prompt_eval_count?: number;
  eval_count?: number;
}): AiTokenUsage {
  if (!payload) {
    return emptyTokenUsage();
  }

  const inputTokens = toFiniteNonNegativeInt(payload.prompt_eval_count);
  const outputTokens = toFiniteNonNegativeInt(payload.eval_count);
  const totalTokens =
    inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null;

  return {
    inputTokens,
    outputTokens,
    totalTokens,
  };
}
