import { z } from "zod";
import type { AiProviderName } from "@reposentinel/shared";
import type { AiGenerationService } from "../../ai/index.js";

export const GeneratedAnswerDraftSchema = z.object({
  answer: z.string().trim().min(1),
  citedEvidenceIds: z.array(z.string().trim().min(2)).max(20),
  abstained: z.boolean(),
  abstainReason: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1),
});

export type GeneratedAnswerDraft = z.infer<typeof GeneratedAnswerDraftSchema>;

export interface AnswerGenerationOutput {
  draft: GeneratedAnswerDraft;
  provider: AiProviderName;
  model: string;
  fallbackUsed: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export async function runAnswerGenerator(params: {
  systemPrompt: string;
  userPrompt: string;
  aiService: AiGenerationService;
  requestId?: string;
}): Promise<AnswerGenerationOutput> {
  const response = await params.aiService.generateStructured({
    systemPrompt: params.systemPrompt,
    prompt: params.userPrompt,
    schema: GeneratedAnswerDraftSchema,
    schemaName: "RepositoryAssistantAnswer",
    temperature: 0.1,
    maxTokens: 1200,
    requestId: params.requestId,
  });

  return {
    draft: response.data,
    provider: response.telemetry.provider,
    model: response.telemetry.model,
    fallbackUsed: response.telemetry.fallbackUsed,
    inputTokens: response.usage.inputTokens,
    outputTokens: response.usage.outputTokens,
    totalTokens: response.usage.totalTokens,
  };
}
