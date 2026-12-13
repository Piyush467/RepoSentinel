import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  analyzeRepoPullRequestHandler,
  cancelRepoPrAnalysisHandler,
  completeGitHubOAuthHandler,
  connectRepoGitHubLinkHandler,
  disconnectGitHubAccountHandler,
  disconnectRepoGitHubHandler,
  getGitHubOverviewHandler,
  getRepoGitHubLinkHandler,
  getRepoPullRequestDetailHandler,
  handleGitHubWebhookPost,
  listAccessibleGitHubReposHandler,
  listRepoPullRequestsHandler,
  previewRepoPrPublishHandler,
  publishRepoPrAnalysisHandler,
  startGitHubOAuthHandler,
  syncRepoGitHubHandler,
  updateRepoGitHubAutomationHandler,
} from "./github.controller.js";

export function createGitHubRouter(): Router {
  const router = Router();

  // Signed GitHub webhook receiver (no user JWT required; strictly verified via HMAC SHA-256)
  router.post("/webhooks", handleGitHubWebhookPost);

  // Authenticated user endpoints
  router.use(authenticate);
  router.get("/overview", getGitHubOverviewHandler);
  router.post("/oauth/start", startGitHubOAuthHandler);
  router.post("/oauth/callback", completeGitHubOAuthHandler);
  router.delete("/connection", disconnectGitHubAccountHandler);
  router.get("/accessible-repositories", listAccessibleGitHubReposHandler);

  return router;
}

export function createRepositoryGitHubRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);
  router.get("/", getRepoGitHubLinkHandler);
  router.post("/connect", connectRepoGitHubLinkHandler);
  router.post("/sync", syncRepoGitHubHandler);
  router.patch("/automation", updateRepoGitHubAutomationHandler);
  router.delete("/", disconnectRepoGitHubHandler);

  router.get("/pull-requests", listRepoPullRequestsHandler);
  router.get("/pull-requests/:prNumber", getRepoPullRequestDetailHandler);
  router.post("/pull-requests/:prNumber/analyze", analyzeRepoPullRequestHandler);
  router.post("/pull-requests/:prNumber/analyses/:analysisId/cancel", cancelRepoPrAnalysisHandler);
  router.get("/pull-requests/:prNumber/analyses/:analysisId/preview", previewRepoPrPublishHandler);
  router.post(
    "/pull-requests/:prNumber/analyses/:analysisId/publish",
    publishRepoPrAnalysisHandler,
  );

  return router;
}
