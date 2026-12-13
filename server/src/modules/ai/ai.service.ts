import type { AiHealthSummaryPayload } from "@reposentinel/shared";
import { getSharedAiGenerationService } from "../../services/ai/index.js";

export async function getAiProvidersHealthSummary(): Promise<AiHealthSummaryPayload> {
  return getSharedAiGenerationService().checkHealth();
}
