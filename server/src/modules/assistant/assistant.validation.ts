import { z } from "zod";
import {
  createConversationRequestSchema,
  sendAssistantMessageRequestSchema,
} from "@reposentinel/shared";

export const repoParamSchema = z.object({
  id: z.string().trim().min(1),
});

export const conversationParamSchema = z.object({
  id: z.string().trim().min(1),
  conversationId: z.string().trim().min(1),
});

export { createConversationRequestSchema, sendAssistantMessageRequestSchema };
