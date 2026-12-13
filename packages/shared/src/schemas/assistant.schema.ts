import { z } from "zod";
import { aiProviderNameSchema } from "./ai.schema.js";
import { retrievalMethodSchema } from "./rag.schema.js";

export const questionCategorySchema = z.enum([
  "GENERAL_REPOSITORY",
  "FILE_EXPLANATION",
  "FUNCTION_EXPLANATION",
  "SYMBOL_LOOKUP",
  "DEPENDENCY_ANALYSIS",
  "AUTHENTICATION_FLOW",
  "SECURITY_ANALYSIS",
  "CODE_FLOW",
  "ARCHITECTURE",
  "COMPARISON",
  "UNKNOWN",
]);

export const conversationMessageRoleSchema = z.enum(["USER", "ASSISTANT"]);

export const createConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

export const sendAssistantMessageRequestSchema = z.object({
  content: z.string().trim().min(1, "Question cannot be empty").max(2000),
});

export const messageCitationSchema = z.object({
  id: z.string(),
  messageId: z.string(),
  repositoryId: z.string(),
  fileId: z.string().nullable(),
  chunkId: z.string().nullable(),
  evidenceId: z.string(),
  relativePath: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  symbolName: z.string().nullable(),
  qualifiedName: z.string().nullable(),
  language: z.string().nullable(),
  retrievalMethod: retrievalMethodSchema.nullable(),
  score: z.number().nullable(),
  createdAt: z.string(),
});

export const conversationMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: conversationMessageRoleSchema,
  content: z.string(),
  questionCategory: questionCategorySchema.nullable(),
  abstained: z.boolean(),
  confidence: z.number().nullable(),
  provider: aiProviderNameSchema.nullable(),
  model: z.string().nullable(),
  fallbackUsed: z.boolean(),
  inputTokens: z.number().int().nonnegative().nullable(),
  outputTokens: z.number().int().nonnegative().nullable(),
  totalTokens: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  retrievalAttempts: z.number().int().nonnegative(),
  citations: z.array(messageCitationSchema),
  createdAt: z.string(),
});

export const conversationSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  userId: z.string(),
  title: z.string(),
  lastQuestionCategory: questionCategorySchema.nullable(),
  messageCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const conversationDetailSchema = conversationSummarySchema.extend({
  messages: z.array(conversationMessageSchema),
});

export const assistantWorkflowSummarySchema = z.object({
  category: questionCategorySchema,
  retrievalAttempts: z.number().int().nonnegative(),
  evidenceCount: z.number().int().nonnegative(),
  abstained: z.boolean(),
  provider: aiProviderNameSchema.nullable(),
  model: z.string().nullable(),
  fallbackUsed: z.boolean(),
  durationMs: z.number().int().nonnegative(),
  citationValidationPassed: z.boolean(),
});

export const createConversationResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    conversation: conversationSummarySchema,
  }),
  timestamp: z.string(),
});

export const listConversationsResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    items: z.array(conversationSummarySchema),
  }),
  timestamp: z.string(),
});

export const conversationDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    conversation: conversationDetailSchema,
  }),
  timestamp: z.string(),
});

export const deleteConversationResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    deleted: z.boolean(),
    id: z.string(),
  }),
  timestamp: z.string(),
});

export const sendAssistantMessageResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    conversation: conversationSummarySchema,
    userMessage: conversationMessageSchema,
    assistantMessage: conversationMessageSchema,
    workflow: assistantWorkflowSummarySchema,
  }),
  timestamp: z.string(),
});

export type CreateConversationInput = z.infer<typeof createConversationRequestSchema>;
export type SendAssistantMessageInput = z.infer<typeof sendAssistantMessageRequestSchema>;
