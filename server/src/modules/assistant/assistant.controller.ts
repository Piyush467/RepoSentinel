import type {
  ApiSuccessResponse,
  ConversationDetail,
  ConversationSummary,
  SendAssistantMessagePayload,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AiProviderError } from "../../services/ai/index.js";
import { AppError } from "../../utils/app-error.js";
import {
  createOwnedConversation,
  deleteOwnedConversation,
  getOwnedConversationDetail,
  listOwnedConversations,
  sendOwnedAssistantMessage,
} from "./assistant.service.js";
import {
  conversationParamSchema,
  createConversationRequestSchema,
  repoParamSchema,
  sendAssistantMessageRequestSchema,
} from "./assistant.validation.js";

function requireAuthenticatedUserId(req: Request): string {
  if (!req.user) {
    throw new AppError({
      message: "Authentication required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }
  return req.user.id;
}

function writeSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export async function createConversationHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const body = createConversationRequestSchema.parse(req.body ?? {});
  const conversation = await createOwnedConversation(userId, id, body);

  const responseBody: ApiSuccessResponse<{ conversation: ConversationSummary }> = {
    status: "success",
    data: { conversation },
    timestamp: new Date().toISOString(),
  };

  res.status(201).json(responseBody);
}

export async function listConversationsHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id } = repoParamSchema.parse(req.params);
  const items = await listOwnedConversations(userId, id);

  const responseBody: ApiSuccessResponse<{ items: ConversationSummary[] }> = {
    status: "success",
    data: { items },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function getConversationDetailHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, conversationId } = conversationParamSchema.parse(req.params);
  const conversation = await getOwnedConversationDetail(userId, id, conversationId);

  const responseBody: ApiSuccessResponse<{ conversation: ConversationDetail }> = {
    status: "success",
    data: { conversation },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function deleteConversationHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, conversationId } = conversationParamSchema.parse(req.params);
  const result = await deleteOwnedConversation(userId, id, conversationId);

  const responseBody: ApiSuccessResponse<{ deleted: boolean; id: string }> = {
    status: "success",
    data: result,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function sendAssistantMessageHandler(req: Request, res: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(req);
  const { id, conversationId } = conversationParamSchema.parse(req.params);
  const body = sendAssistantMessageRequestSchema.parse(req.body);
  const wantsSse = req.headers.accept?.includes("text/event-stream") || req.query.stream === "true";

  const abortController = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;

  if (!wantsSse) {
    try {
      const payload = await sendOwnedAssistantMessage(userId, id, conversationId, body, {
        requestId,
        deps: { abortSignal: abortController.signal },
      });

      const responseBody: ApiSuccessResponse<SendAssistantMessagePayload> = {
        status: "success",
        data: payload,
        timestamp: new Date().toISOString(),
      };
      res.status(201).json(responseBody);
      return;
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw new AppError({
          message: error.safeMessage,
          statusCode: error.statusCode,
          code: error.category,
        });
      }
      throw error;
    }
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  try {
    const payload = await sendOwnedAssistantMessage(userId, id, conversationId, body, {
      requestId,
      deps: {
        abortSignal: abortController.signal,
        onProgress: (event) => {
          writeSseEvent(res, "status", event);
        },
      },
    });

    if (!abortController.signal.aborted) {
      writeSseEvent(res, "message", payload);
      writeSseEvent(res, "done", { ok: true });
    }
  } catch (error) {
    if (!abortController.signal.aborted) {
      const safeMessage =
        error instanceof AiProviderError
          ? error.safeMessage
          : error instanceof AppError
            ? error.message
            : "Assistant message generation failed";
      const code =
        error instanceof AiProviderError
          ? error.category
          : error instanceof AppError
            ? error.code
            : "ASSISTANT_ERROR";
      writeSseEvent(res, "error", { code, message: safeMessage });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
