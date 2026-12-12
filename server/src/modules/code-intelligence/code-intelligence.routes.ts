import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  getCircularDependenciesHandler,
  getCodeIntelligenceStatusHandler,
  getCodeIntelligenceSummaryHandler,
  getDependencyGraphHandler,
  getFileImpactHandler,
  getFileSymbolsHandler,
  getSymbolDetailHandler,
  listDependenciesHandler,
  listSymbolsHandler,
  triggerCodeIntelligenceAnalyzeHandler,
} from "./code-intelligence.controller.js";

export function createCodeIntelligenceRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);

  router.get("/code-intelligence", getCodeIntelligenceSummaryHandler);
  router.get("/code-intelligence/status", getCodeIntelligenceStatusHandler);
  router.post("/code-intelligence/analyze", triggerCodeIntelligenceAnalyzeHandler);

  router.get("/symbols", listSymbolsHandler);
  router.get("/symbols/:symbolId", getSymbolDetailHandler);
  router.get("/files/:fileId/symbols", getFileSymbolsHandler);

  router.get("/dependencies", listDependenciesHandler);
  router.get("/dependencies/graph", getDependencyGraphHandler);
  router.get("/dependencies/cycles", getCircularDependenciesHandler);
  router.get("/dependencies/impact/:fileId", getFileImpactHandler);

  return router;
}
