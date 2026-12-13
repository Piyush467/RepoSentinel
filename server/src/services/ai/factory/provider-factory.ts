import type { AiProviderName } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import type { AiProvider } from "../interfaces/ai-provider.interface.js";
import { GeminiProvider, type GeminiProviderOptions } from "../providers/gemini.provider.js";
import { OllamaProvider, type OllamaProviderOptions } from "../providers/ollama.provider.js";

export interface AiProviderRegistry {
  gemini: AiProvider;
  ollama: AiProvider;
}

export interface CreateAiProvidersOptions {
  gemini?: GeminiProviderOptions;
  ollama?: OllamaProviderOptions;
  primaryProvider?: AiProviderName;
  fallbackProvider?: AiProviderName;
  fallbackEnabled?: boolean;
}

export interface ResolvedAiProviderChain {
  primaryProviderName: AiProviderName;
  fallbackProviderName: AiProviderName;
  fallbackEnabled: boolean;
  primary: AiProvider;
  fallback: AiProvider | null;
  providers: AiProviderRegistry;
}

export function createAiProviderRegistry(
  options: CreateAiProvidersOptions = {},
): ResolvedAiProviderChain {
  const providers: AiProviderRegistry = {
    gemini: new GeminiProvider(options.gemini),
    ollama: new OllamaProvider(options.ollama),
  };

  const primaryProviderName = options.primaryProvider ?? env.AI_PRIMARY_PROVIDER;
  const fallbackProviderName = options.fallbackProvider ?? env.AI_FALLBACK_PROVIDER;
  const fallbackEnabled = options.fallbackEnabled ?? env.AI_FALLBACK_ENABLED;

  const primary = providers[primaryProviderName];
  const fallback =
    fallbackEnabled && fallbackProviderName !== primaryProviderName
      ? providers[fallbackProviderName]
      : null;

  return {
    primaryProviderName,
    fallbackProviderName,
    fallbackEnabled,
    primary,
    fallback,
    providers,
  };
}
