export type AiProviderName = "gemini" | "ollama";

export type AiProviderHealthState =
  "healthy" | "unconfigured" | "disabled" | "unavailable" | "degraded";

export type AiProviderRole = "primary" | "fallback" | "secondary";

export interface AiProviderHealthStatus {
  provider: AiProviderName;
  role: AiProviderRole;
  configured: boolean;
  enabled: boolean;
  reachable: boolean;
  modelAvailable: boolean;
  modelName: string;
  status: AiProviderHealthState;
  latencyMs: number | null;
  message: string;
  checkedAt: string;
}

export type AiOverallStatus = "ready" | "degraded" | "unavailable";

export interface AiHealthSummaryPayload {
  primaryProvider: AiProviderName;
  fallbackProvider: AiProviderName;
  fallbackEnabled: boolean;
  overallStatus: AiOverallStatus;
  providers: AiProviderHealthStatus[];
  checkedAt: string;
}
