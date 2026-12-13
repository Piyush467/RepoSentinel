import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { AiProviderName, QuestionCategory } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import { getSharedAiGenerationService } from "../../ai/index.js";
import { runAnswerGenerator, type GeneratedAnswerDraft } from "../nodes/answer-generator.js";
import { validateDraftCitations } from "../nodes/citation-validator.js";
import { buildPromptHardenedContext } from "../nodes/context-builder.js";
import { evaluateRetrievedEvidence } from "../nodes/evidence-evaluator.js";
import { buildFinalAssistantResponse } from "../nodes/finalize-response.js";
import { classifyQuestionText } from "../nodes/question-classifier.js";
import { buildRetrievalPlan } from "../nodes/query-planner.js";
import { rewriteRetrievalPlan } from "../nodes/query-rewriter.js";
import { executeRepositoryRetrieval } from "../nodes/repository-retriever.js";
import type {
  AssistantClassificationResult,
  AssistantDependencyContext,
  AssistantEvidenceEvaluation,
  AssistantEvidenceItem,
  AssistantHistoryTurn,
  AssistantRepositoryMetadata,
  AssistantRetrievalPlan,
  AssistantSecurityContext,
  AssistantWorkflowDeps,
  AssistantWorkflowResult,
  ValidatedCitationDraft,
} from "../types.js";

const replaceValue = <T>() => ({
  reducer: (_prev: T, next: T) => next,
});

const AssistantGraphAnnotation = Annotation.Root({
  repositoryId: Annotation<string>(replaceValue<string>()),
  question: Annotation<string>(replaceValue<string>()),
  history: Annotation<AssistantHistoryTurn[]>(replaceValue<AssistantHistoryTurn[]>()),
  requestId: Annotation<string | undefined>(replaceValue<string | undefined>()),
  startMs: Annotation<number>(replaceValue<number>()),

  classification: Annotation<AssistantClassificationResult | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  plan: Annotation<AssistantRetrievalPlan | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  retrievalAttempts: Annotation<number>({
    reducer: (_p, n) => n,
    default: () => 0,
  }),
  metadata: Annotation<AssistantRepositoryMetadata | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  evidence: Annotation<AssistantEvidenceItem[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  dependencies: Annotation<AssistantDependencyContext[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  securityFindings: Annotation<AssistantSecurityContext[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  matchedTargetPaths: Annotation<string[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  matchedTargetSymbols: Annotation<string[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  evaluation: Annotation<AssistantEvidenceEvaluation | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  builtSystemPrompt: Annotation<string>({
    reducer: (_p, n) => n,
    default: () => "",
  }),
  builtUserPrompt: Annotation<string>({
    reducer: (_p, n) => n,
    default: () => "",
  }),
  draft: Annotation<GeneratedAnswerDraft | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  citationRepairAttempts: Annotation<number>({
    reducer: (_p, n) => n,
    default: () => 0,
  }),
  citationRepairFeedback: Annotation<string | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  validatedCitations: Annotation<ValidatedCitationDraft[]>({
    reducer: (_p, n) => n,
    default: () => [],
  }),
  citationValidationPassed: Annotation<boolean>({
    reducer: (_p, n) => n,
    default: () => true,
  }),
  provider: Annotation<AiProviderName | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  model: Annotation<string | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  fallbackUsed: Annotation<boolean>({
    reducer: (_p, n) => n,
    default: () => false,
  }),
  inputTokens: Annotation<number | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  outputTokens: Annotation<number | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  totalTokens: Annotation<number | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
  finalResult: Annotation<AssistantWorkflowResult | null>({
    reducer: (_p, n) => n,
    default: () => null,
  }),
});

type GraphState = typeof AssistantGraphAnnotation.State;

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Assistant workflow aborted by client", "AbortError");
  }
}

export async function runRepositoryAssistantWorkflow(
  params: {
    repositoryId: string;
    question: string;
    history?: AssistantHistoryTurn[];
    requestId?: string;
  },
  deps: AssistantWorkflowDeps = {},
): Promise<AssistantWorkflowResult> {
  const aiService = deps.aiService ?? getSharedAiGenerationService();
  const maxRetrievalAttempts = deps.maxRetrievalAttempts ?? env.ASSISTANT_MAX_RETRIEVAL_ATTEMPTS;
  const maxEvidenceItems = deps.maxEvidenceItems ?? env.ASSISTANT_MAX_EVIDENCE_ITEMS;
  const maxContextChars = deps.maxContextChars ?? env.ASSISTANT_MAX_CONTEXT_CHARS;
  const emit = deps.onProgress;

  const workflow = new StateGraph(AssistantGraphAnnotation)
    .addNode("classifyQuestion", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({ node: "classifyQuestion", stage: "Classifying repository question" });
      const classification = classifyQuestionText(state.question);
      return { classification };
    })
    .addNode("planRetrieval", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({ node: "planRetrieval", stage: "Planning hybrid AST + vector retrieval" });
      const classification = state.classification ?? classifyQuestionText(state.question);
      const plan = buildRetrievalPlan({
        question: state.question,
        classification,
        maxEvidenceItems,
      });
      return { plan };
    })
    .addNode("retrieveEvidence", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      const nextAttempt = state.retrievalAttempts + 1;
      emit?.({
        node: "retrieveEvidence",
        stage: `Retrieving repository evidence (attempt ${nextAttempt}/${maxRetrievalAttempts})`,
        retrievalAttempt: nextAttempt,
      });

      const classification = state.classification ?? classifyQuestionText(state.question);
      const plan =
        state.plan ??
        buildRetrievalPlan({
          question: state.question,
          classification,
          maxEvidenceItems,
        });

      const retrieved = await executeRepositoryRetrieval({
        repositoryId: state.repositoryId,
        plan,
        queryKeywords: classification.queryKeywords,
        maxEvidenceItems,
        deps: {
          embeddingProvider: deps.embeddingProvider,
          vectorStore: deps.vectorStore,
        },
      });

      return {
        retrievalAttempts: nextAttempt,
        metadata: retrieved.metadata,
        evidence: retrieved.evidence,
        dependencies: retrieved.dependencies,
        securityFindings: retrieved.securityFindings,
        matchedTargetPaths: retrieved.matchedTargetPaths,
        matchedTargetSymbols: retrieved.matchedTargetSymbols,
      };
    })
    .addNode("evaluateEvidence", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "evaluateEvidence",
        stage: "Evaluating evidence sufficiency",
        retrievalAttempt: state.retrievalAttempts,
        evidenceCount: state.evidence.length,
      });

      const classification = state.classification ?? classifyQuestionText(state.question);
      const evaluation = evaluateRetrievedEvidence({
        question: state.question,
        category: classification.category,
        queryKeywords: classification.queryKeywords,
        extractedPaths: classification.extractedPaths,
        extractedSymbols: classification.extractedSymbols,
        matchedTargetPaths: state.matchedTargetPaths,
        matchedTargetSymbols: state.matchedTargetSymbols,
        metadata: state.metadata!,
        evidence: state.evidence,
        dependencies: state.dependencies,
        securityFindings: state.securityFindings,
      });

      return { evaluation };
    })
    .addNode("rewriteQuery", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "rewriteQuery",
        stage: "Reformulating retrieval queries for additional evidence",
        retrievalAttempt: state.retrievalAttempts,
      });

      const classification = state.classification ?? classifyQuestionText(state.question);
      const nextPlan = await rewriteRetrievalPlan({
        question: state.question,
        classification,
        previousPlan: state.plan!,
        missingSignals: state.evaluation?.missingSignals ?? [],
        metadata: state.metadata!,
        aiService,
      });

      return { plan: nextPlan };
    })
    .addNode("buildContext", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "buildContext",
        stage: "Constructing prompt-hardened citation context",
        evidenceCount: state.evidence.length,
      });

      const built = buildPromptHardenedContext({
        question: state.question,
        metadata: state.metadata!,
        evidence: state.evidence,
        dependencies: state.dependencies,
        securityFindings: state.securityFindings,
        history: state.history,
        maxContextChars,
        citationRepairFeedback: state.citationRepairFeedback,
      });

      return {
        builtSystemPrompt: built.systemPrompt,
        builtUserPrompt: built.userPrompt,
      };
    })
    .addNode("generateAnswer", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "generateAnswer",
        stage:
          state.citationRepairAttempts > 0
            ? "Regenerating answer to enforce strict citation grounding"
            : "Generating grounded answer",
        evidenceCount: state.evidence.length,
      });

      const promptToSend = state.citationRepairFeedback
        ? buildPromptHardenedContext({
            question: state.question,
            metadata: state.metadata!,
            evidence: state.evidence,
            dependencies: state.dependencies,
            securityFindings: state.securityFindings,
            history: state.history,
            maxContextChars,
            citationRepairFeedback: state.citationRepairFeedback,
          })
        : {
            systemPrompt: state.builtSystemPrompt,
            userPrompt: state.builtUserPrompt,
          };

      const gen = await runAnswerGenerator({
        systemPrompt: promptToSend.systemPrompt,
        userPrompt: promptToSend.userPrompt,
        aiService,
        requestId: state.requestId,
      });

      return {
        draft: gen.draft,
        provider: gen.provider,
        model: gen.model,
        fallbackUsed: gen.fallbackUsed,
        inputTokens: (state.inputTokens ?? 0) + (gen.inputTokens ?? 0) || gen.inputTokens,
        outputTokens: (state.outputTokens ?? 0) + (gen.outputTokens ?? 0) || gen.outputTokens,
        totalTokens: (state.totalTokens ?? 0) + (gen.totalTokens ?? 0) || gen.totalTokens,
      };
    })
    .addNode("validateCitations", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "validateCitations",
        stage: "Validating source file paths and line citations",
        evidenceCount: state.evidence.length,
      });

      const validation = validateDraftCitations({
        draft: state.draft!,
        evidence: state.evidence,
      });

      return {
        draft: state.draft ? { ...state.draft, answer: validation.cleanedAnswer } : null,
        validatedCitations: validation.validatedCitations,
        citationValidationPassed: validation.passed,
        citationRepairFeedback: validation.feedbackMessage,
        citationRepairAttempts: validation.passed
          ? state.citationRepairAttempts
          : state.citationRepairAttempts + 1,
      };
    })
    .addNode("finalizeResponse", async (state: GraphState) => {
      assertNotAborted(deps.abortSignal);
      emit?.({
        node: "finalizeResponse",
        stage: "Finalizing citation-backed response",
        evidenceCount: state.evidence.length,
      });

      const category: QuestionCategory = state.classification?.category ?? "UNKNOWN";
      const finalResult = buildFinalAssistantResponse({
        question: state.question,
        category,
        metadata: state.metadata,
        evaluation: state.evaluation,
        draft: state.draft,
        validatedCitations: state.validatedCitations,
        citationValidationPassed: state.citationValidationPassed,
        provider: state.provider,
        model: state.model,
        fallbackUsed: state.fallbackUsed,
        inputTokens: state.inputTokens,
        outputTokens: state.outputTokens,
        totalTokens: state.totalTokens,
        durationMs: Math.max(0, Date.now() - state.startMs),
        retrievalAttempts: state.retrievalAttempts,
        evidenceCount: state.evidence.length,
      });

      return { finalResult };
    })
    .addEdge(START, "classifyQuestion")
    .addEdge("classifyQuestion", "planRetrieval")
    .addEdge("planRetrieval", "retrieveEvidence")
    .addEdge("retrieveEvidence", "evaluateEvidence")
    .addConditionalEdges(
      "evaluateEvidence",
      (state: GraphState) => {
        if (state.evaluation?.sufficient) {
          return "proceed";
        }
        if (state.retrievalAttempts < maxRetrievalAttempts) {
          return "rewrite";
        }
        return "abstain";
      },
      {
        proceed: "buildContext",
        rewrite: "rewriteQuery",
        abstain: "finalizeResponse",
      },
    )
    .addEdge("rewriteQuery", "retrieveEvidence")
    .addEdge("buildContext", "generateAnswer")
    .addEdge("generateAnswer", "validateCitations")
    .addConditionalEdges(
      "validateCitations",
      (state: GraphState) => {
        if (state.citationValidationPassed || state.citationRepairAttempts > 1) {
          return "finalize";
        }
        return "regenerate";
      },
      {
        regenerate: "generateAnswer",
        finalize: "finalizeResponse",
      },
    )
    .addEdge("finalizeResponse", END);

  const compiled = workflow.compile();
  const outputState = await compiled.invoke({
    repositoryId: params.repositoryId,
    question: params.question,
    history: params.history ?? [],
    requestId: params.requestId,
    startMs: Date.now(),
  });

  if (!outputState.finalResult) {
    throw new Error("Assistant workflow completed without producing finalResult");
  }

  return outputState.finalResult;
}
