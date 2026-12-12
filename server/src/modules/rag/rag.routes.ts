import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  getIndexingOverviewHandler,
  getRagHealthHandler,
  listChunksHandler,
  searchRepositoryHandler,
  triggerIndexingHandler,
} from "./rag.controller.js";

export function createRagRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);

  router.post("/indexing", triggerIndexingHandler);
  router.get("/indexing", getIndexingOverviewHandler);
  router.get("/indexing/health", getRagHealthHandler);
  router.post("/search", searchRepositoryHandler);
  router.get("/chunks", listChunksHandler);

  return router;
}
