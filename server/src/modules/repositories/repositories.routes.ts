import { Router } from "express";
import { authenticate, validateBody } from "../../middleware/index.js";
import { createRepositoryAnalyticsRouter } from "../analytics/analytics.routes.js";
import { createAssistantRouter } from "../assistant/assistant.routes.js";
import { createCodeIntelligenceRouter } from "../code-intelligence/code-intelligence.routes.js";
import { createCodeReviewRouter } from "../code-review/code-review.routes.js";
import { createRepositoryGitHubRouter } from "../github/github.routes.js";
import { createRagRouter } from "../rag/rag.routes.js";
import { createSecurityAnalysisRouter } from "../security-analysis/security-analysis.routes.js";
import {
  deleteRepositoryHandler,
  getRepositoryDetailHandler,
  getRepositoryStatusHandler,
  importGithubRepositoryHandler,
  listRepositoriesHandler,
  listRepositoryFilesHandler,
  retryRepositoryHandler,
  uploadRepositoryZipHandler,
} from "./repositories.controller.js";
import { githubImportSchema } from "./repositories.validation.js";
import { uploadSingleZipMiddleware } from "./upload.middleware.js";

export function createRepositoriesRouter(): Router {
  const router = Router();

  router.use(authenticate);

  router.get("/", listRepositoriesHandler);
  router.post("/upload", uploadSingleZipMiddleware, uploadRepositoryZipHandler);
  router.post("/github", validateBody(githubImportSchema), importGithubRepositoryHandler);
  router.get("/:id", getRepositoryDetailHandler);
  router.get("/:id/status", getRepositoryStatusHandler);
  router.get("/:id/files", listRepositoryFilesHandler);
  router.post("/:id/retry", retryRepositoryHandler);
  router.delete("/:id", deleteRepositoryHandler);
  router.use("/:id", createCodeIntelligenceRouter());
  router.use("/:id", createSecurityAnalysisRouter());
  router.use("/:id", createRagRouter());
  router.use("/:id", createCodeReviewRouter());
  router.use("/:id", createRepositoryAnalyticsRouter());
  router.use("/:id/assistant", createAssistantRouter());
  router.use("/:id/github", createRepositoryGitHubRouter());

  return router;
}
