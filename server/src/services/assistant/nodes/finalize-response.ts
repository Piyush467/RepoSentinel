import { scrubSensitiveSecrets } from "../../ai/index.js";
import type {
  AssistantEvidenceEvaluation,
  AssistantRepositoryMetadata,
  AssistantWorkflowResult,
  ValidatedCitationDraft,
} from "../types.js";
import type { GeneratedAnswerDraft } from "./answer-generator.js";

export function buildInsufficientEvidenceAnswer(params: {
  question: string;
  metadata: AssistantRepositoryMetadata | null;
  evaluation: AssistantEvidenceEvaluation | null;
}): string {
  const repoLabel = params.metadata
    ? `${params.metadata.name} (${params.metadata.fullName})`
    : "this repository";
  const reason =
    params.evaluation?.reason ??
    "Sufficient verified repository evidence was not found to answer this question.";
  const indexNotice =
    params.metadata && params.metadata.indexedChunkCount === 0
      ? " Note: Build or refresh the RAG vector index on this repository if you recently uploaded it."
      : "";

  return [
    `I cannot reliably answer that question from the verified evidence retrieved in ${repoLabel}.`,
    "",
    `Reason: ${reason}${indexNotice}`,
  ].join("\n");
}

export function buildFinalAssistantResponse(params: {
  question: string;
  category: AssistantWorkflowResult["category"];
  metadata: AssistantRepositoryMetadata | null;
  evaluation: AssistantEvidenceEvaluation | null;
  draft: GeneratedAnswerDraft | null;
  validatedCitations: ValidatedCitationDraft[];
  citationValidationPassed: boolean;
  provider: AssistantWorkflowResult["provider"];
  model: string | null;
  fallbackUsed: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  durationMs: number;
  retrievalAttempts: number;
  evidenceCount: number;
}): AssistantWorkflowResult {
  const shouldAbstain =
    !params.evaluation?.sufficient ||
    !params.draft ||
    params.draft.abstained ||
    (!params.citationValidationPassed && params.validatedCitations.length === 0);

  let finalAnswer: string;
  let finalCitations: ValidatedCitationDraft[];

  if (shouldAbstain || !params.draft) {
    finalAnswer =
      params.draft?.abstained && params.draft.answer.trim()
        ? scrubSensitiveSecrets(params.draft.answer.trim())
        : buildInsufficientEvidenceAnswer({
            question: params.question,
            metadata: params.metadata,
            evaluation: params.evaluation,
          });
    finalCitations = params.draft?.abstained ? params.validatedCitations : [];
  } else {
    finalAnswer = scrubSensitiveSecrets(params.draft.answer.trim());
    finalCitations = params.validatedCitations;
  }

  return {
    answer: finalAnswer,
    category: params.category,
    abstained: shouldAbstain,
    confidence: params.draft?.confidence ?? (shouldAbstain ? 0.15 : null),
    citations: finalCitations,
    provider: params.provider,
    model: params.model,
    fallbackUsed: params.fallbackUsed,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    totalTokens: params.totalTokens,
    durationMs: params.durationMs,
    retrievalAttempts: params.retrievalAttempts,
    evidenceCount: params.evidenceCount,
    citationValidationPassed: shouldAbstain ? true : params.citationValidationPassed,
  };
}
