import type { AiProviderName } from "./ai.js";
import type { RetrievalMethod } from "./rag.js";

export type QuestionCategory =
  | "GENERAL_REPOSITORY"
  | "FILE_EXPLANATION"
  | "FUNCTION_EXPLANATION"
  | "SYMBOL_LOOKUP"
  | "DEPENDENCY_ANALYSIS"
  | "AUTHENTICATION_FLOW"
  | "SECURITY_ANALYSIS"
  | "CODE_FLOW"
  | "ARCHITECTURE"
  | "COMPARISON"
  | "UNKNOWN";

export type ConversationMessageRole = "USER" | "ASSISTANT";

export interface MessageCitationItem {
  id: string;
  messageId: string;
  repositoryId: string;
  fileId: string | null;
  chunkId: string | null;
  evidenceId: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName: string | null;
  qualifiedName: string | null;
  language: string | null;
  retrievalMethod: RetrievalMethod | null;
  score: number | null;
  createdAt: string;
}

export interface ConversationMessageItem {
  id: string;
  conversationId: string;
  role: ConversationMessageRole;
  content: string;
  questionCategory: QuestionCategory | null;
  abstained: boolean;
  confidence: number | null;
  provider: AiProviderName | null;
  model: string | null;
  fallbackUsed: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  durationMs: number | null;
  retrievalAttempts: number;
  citations: MessageCitationItem[];
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  repositoryId: string;
  userId: string;
  title: string;
  lastQuestionCategory: QuestionCategory | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessageItem[];
}

export interface AssistantWorkflowSummary {
  category: QuestionCategory;
  retrievalAttempts: number;
  evidenceCount: number;
  abstained: boolean;
  provider: AiProviderName | null;
  model: string | null;
  fallbackUsed: boolean;
  durationMs: number;
  citationValidationPassed: boolean;
}

export interface SendAssistantMessagePayload {
  conversation: ConversationSummary;
  userMessage: ConversationMessageItem;
  assistantMessage: ConversationMessageItem;
  workflow: AssistantWorkflowSummary;
}
