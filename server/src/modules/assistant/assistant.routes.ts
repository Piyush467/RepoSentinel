import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  createConversationHandler,
  deleteConversationHandler,
  getConversationDetailHandler,
  listConversationsHandler,
  sendAssistantMessageHandler,
} from "./assistant.controller.js";

export function createAssistantRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);

  router.post("/conversations", createConversationHandler);
  router.get("/conversations", listConversationsHandler);
  router.get("/conversations/:conversationId", getConversationDetailHandler);
  router.delete("/conversations/:conversationId", deleteConversationHandler);
  router.post("/conversations/:conversationId/messages", sendAssistantMessageHandler);

  return router;
}
