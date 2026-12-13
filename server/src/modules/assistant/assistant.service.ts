import type { Prisma } from "@prisma/client";
import type {
  AiProviderName,
  ConversationDetail,
  ConversationMessageItem,
  ConversationSummary,
  CreateConversationInput,
  MessageCitationItem,
  RetrievalMethod,
  SendAssistantMessageInput,
  SendAssistantMessagePayload,
} from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../config/prisma.js";
import {
  runRepositoryAssistantWorkflow,
  type AssistantHistoryTurn,
  type AssistantWorkflowDeps,
} from "../../services/assistant/index.js";
import { AppError } from "../../utils/app-error.js";

const CITATION_SELECT = {
  id: true,
  messageId: true,
  repositoryId: true,
  fileId: true,
  chunkId: true,
  evidenceId: true,
  relativePath: true,
  startLine: true,
  endLine: true,
  symbolName: true,
  qualifiedName: true,
  language: true,
  retrievalMethod: true,
  score: true,
  createdAt: true,
} as const;

type SelectedCitation = Prisma.MessageCitationGetPayload<{
  select: typeof CITATION_SELECT;
}>;

const MESSAGE_SELECT = {
  id: true,
  conversationId: true,
  role: true,
  content: true,
  questionCategory: true,
  abstained: true,
  confidence: true,
  provider: true,
  model: true,
  fallbackUsed: true,
  inputTokens: true,
  outputTokens: true,
  totalTokens: true,
  durationMs: true,
  retrievalAttempts: true,
  createdAt: true,
  citations: {
    select: CITATION_SELECT,
    orderBy: { createdAt: "asc" as const },
  },
} as const;

type SelectedMessage = Prisma.ConversationMessageGetPayload<{
  select: typeof MESSAGE_SELECT;
}>;

function toCitationItem(row: SelectedCitation): MessageCitationItem {
  return {
    id: row.id,
    messageId: row.messageId,
    repositoryId: row.repositoryId,
    fileId: row.fileId,
    chunkId: row.chunkId,
    evidenceId: row.evidenceId,
    relativePath: row.relativePath,
    startLine: row.startLine,
    endLine: row.endLine,
    symbolName: row.symbolName,
    qualifiedName: row.qualifiedName,
    language: row.language,
    retrievalMethod: (row.retrievalMethod as RetrievalMethod | null) ?? null,
    score: row.score,
    createdAt: row.createdAt.toISOString(),
  };
}

function toMessageItem(row: SelectedMessage): ConversationMessageItem {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    content: row.content,
    questionCategory: row.questionCategory,
    abstained: row.abstained,
    confidence: row.confidence,
    provider: (row.provider as AiProviderName | null) ?? null,
    model: row.model,
    fallbackUsed: row.fallbackUsed,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    totalTokens: row.totalTokens,
    durationMs: row.durationMs,
    retrievalAttempts: row.retrievalAttempts,
    citations: row.citations.map(toCitationItem),
    createdAt: row.createdAt.toISOString(),
  };
}

function toConversationSummary(
  row: {
    id: string;
    repositoryId: string;
    userId: string;
    title: string;
    lastQuestionCategory: ConversationSummary["lastQuestionCategory"];
    createdAt: Date;
    updatedAt: Date;
    _count?: { messages: number };
  },
  explicitMessageCount?: number,
): ConversationSummary {
  return {
    id: row.id,
    repositoryId: row.repositoryId,
    userId: row.userId,
    title: row.title,
    lastQuestionCategory: row.lastQuestionCategory,
    messageCount: explicitMessageCount ?? row._count?.messages ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assertOwnedRepository(ownerId: string, repositoryId: string) {
  const repo = await prisma.repository.findFirst({
    where: { id: repositoryId, ownerId },
    select: { id: true, status: true, name: true },
  });

  if (!repo) {
    throw new AppError({
      message: "Repository not found",
      statusCode: 404,
      code: "REPOSITORY_NOT_FOUND",
    });
  }

  return repo;
}

async function assertOwnedConversation(
  ownerId: string,
  repositoryId: string,
  conversationId: string,
) {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: conversationId,
      repositoryId,
      userId: ownerId,
    },
    select: {
      id: true,
      repositoryId: true,
      userId: true,
      title: true,
      lastQuestionCategory: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { messages: true } },
    },
  });

  if (!conversation) {
    throw new AppError({
      message: "Conversation not found",
      statusCode: 404,
      code: "CONVERSATION_NOT_FOUND",
    });
  }

  return conversation;
}

function buildConversationTitleFromQuestion(question: string): string {
  const collapsed = question.replace(/\s+/g, " ").trim();
  if (collapsed.length <= 72) return collapsed;
  return `${collapsed.slice(0, 69)}...`;
}

export async function createOwnedConversation(
  ownerId: string,
  repositoryId: string,
  input: CreateConversationInput,
): Promise<ConversationSummary> {
  const repo = await assertOwnedRepository(ownerId, repositoryId);
  if (repo.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must complete before starting an assistant conversation",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  const title = input.title?.trim() || "New Conversation";
  const created = await prisma.conversation.create({
    data: {
      repositoryId,
      userId: ownerId,
      title,
    },
    include: {
      _count: { select: { messages: true } },
    },
  });

  return toConversationSummary(created);
}

export async function listOwnedConversations(
  ownerId: string,
  repositoryId: string,
): Promise<ConversationSummary[]> {
  await assertOwnedRepository(ownerId, repositoryId);

  const rows = await prisma.conversation.findMany({
    where: { repositoryId, userId: ownerId },
    orderBy: { updatedAt: "desc" },
    take: 50,
    include: {
      _count: { select: { messages: true } },
    },
  });

  return rows.map((row) => toConversationSummary(row));
}

export async function getOwnedConversationDetail(
  ownerId: string,
  repositoryId: string,
  conversationId: string,
): Promise<ConversationDetail> {
  await assertOwnedRepository(ownerId, repositoryId);
  const conv = await assertOwnedConversation(ownerId, repositoryId, conversationId);

  const messages = await prisma.conversationMessage.findMany({
    where: { conversationId: conv.id },
    orderBy: { createdAt: "asc" },
    select: MESSAGE_SELECT,
  });

  return {
    ...toConversationSummary(conv, messages.length),
    messages: messages.map(toMessageItem),
  };
}

export async function deleteOwnedConversation(
  ownerId: string,
  repositoryId: string,
  conversationId: string,
): Promise<{ deleted: boolean; id: string }> {
  await assertOwnedRepository(ownerId, repositoryId);
  await assertOwnedConversation(ownerId, repositoryId, conversationId);

  await prisma.conversation.delete({
    where: { id: conversationId },
  });

  return { deleted: true, id: conversationId };
}

export async function sendOwnedAssistantMessage(
  ownerId: string,
  repositoryId: string,
  conversationId: string,
  input: SendAssistantMessageInput,
  options: {
    requestId?: string;
    deps?: AssistantWorkflowDeps;
  } = {},
): Promise<SendAssistantMessagePayload> {
  const repo = await assertOwnedRepository(ownerId, repositoryId);
  if (repo.status !== "COMPLETED") {
    throw new AppError({
      message: "Repository ingestion must complete before asking questions",
      statusCode: 400,
      code: "REPOSITORY_NOT_READY",
    });
  }

  const conv = await assertOwnedConversation(ownerId, repositoryId, conversationId);

  // Bounded history window (never resends unlimited conversation turns)
  const historyRows =
    env.ASSISTANT_MAX_HISTORY_TURNS > 0
      ? await prisma.conversationMessage.findMany({
          where: { conversationId: conv.id },
          orderBy: { createdAt: "desc" },
          take: env.ASSISTANT_MAX_HISTORY_TURNS,
          select: { role: true, content: true },
        })
      : [];

  const boundedHistory: AssistantHistoryTurn[] = historyRows.reverse().map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const workflowResult = await runRepositoryAssistantWorkflow(
    {
      repositoryId,
      question: input.content,
      history: boundedHistory,
      requestId: options.requestId,
    },
    options.deps,
  );

  const nextTitle =
    conv.title === "New Conversation"
      ? buildConversationTitleFromQuestion(input.content)
      : conv.title;

  const { userMessage, assistantMessage, updatedConv } = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.conversationMessage.create({
      data: {
        conversationId: conv.id,
        role: "USER",
        content: input.content,
        questionCategory: workflowResult.category,
      },
      select: MESSAGE_SELECT,
    });

    const createdAssistant = await tx.conversationMessage.create({
      data: {
        conversationId: conv.id,
        role: "ASSISTANT",
        content: workflowResult.answer,
        questionCategory: workflowResult.category,
        abstained: workflowResult.abstained,
        confidence: workflowResult.confidence,
        provider: workflowResult.provider,
        model: workflowResult.model,
        fallbackUsed: workflowResult.fallbackUsed,
        inputTokens: workflowResult.inputTokens,
        outputTokens: workflowResult.outputTokens,
        totalTokens: workflowResult.totalTokens,
        durationMs: workflowResult.durationMs,
        retrievalAttempts: workflowResult.retrievalAttempts,
        citations:
          workflowResult.citations.length > 0
            ? {
                create: workflowResult.citations.map((c) => ({
                  repositoryId,
                  fileId: c.fileId,
                  chunkId: c.chunkId,
                  evidenceId: c.evidenceId,
                  relativePath: c.relativePath,
                  startLine: c.startLine,
                  endLine: c.endLine,
                  symbolName: c.symbolName,
                  qualifiedName: c.qualifiedName,
                  language: c.language,
                  retrievalMethod: c.retrievalMethod,
                  score: c.score,
                })),
              }
            : undefined,
      },
      select: MESSAGE_SELECT,
    });

    const updated = await tx.conversation.update({
      where: { id: conv.id },
      data: {
        title: nextTitle,
        lastQuestionCategory: workflowResult.category,
      },
      include: {
        _count: { select: { messages: true } },
      },
    });

    return {
      userMessage: createdUser,
      assistantMessage: createdAssistant,
      updatedConv: updated,
    };
  });

  return {
    conversation: toConversationSummary(updatedConv),
    userMessage: toMessageItem(userMessage),
    assistantMessage: toMessageItem(assistantMessage),
    workflow: {
      category: workflowResult.category,
      retrievalAttempts: workflowResult.retrievalAttempts,
      evidenceCount: workflowResult.evidenceCount,
      abstained: workflowResult.abstained,
      provider: workflowResult.provider,
      model: workflowResult.model,
      fallbackUsed: workflowResult.fallbackUsed,
      durationMs: workflowResult.durationMs,
      citationValidationPassed: workflowResult.citationValidationPassed,
    },
  };
}
