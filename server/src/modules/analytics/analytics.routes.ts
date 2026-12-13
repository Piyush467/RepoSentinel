import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  getCodeReviewSummaryHandler,
  getCodeReviewTrendsHandler,
  getGlobalActivityHandler,
  getGlobalOverviewHandler,
  getRepositoryAnalyticsHandler,
  getRepositoryAnalyticsHistoryHandler,
  getRepositoryHealthListHandler,
  getSecurityFindingsHandler,
  getSecuritySummaryHandler,
  getSecurityTrendsHandler,
} from "./analytics.controller.js";

export function createGlobalAnalyticsRouter(): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/overview", getGlobalOverviewHandler);
  router.get("/repository-health", getRepositoryHealthListHandler);
  router.get("/activity", getGlobalActivityHandler);

  router.get("/security/summary", getSecuritySummaryHandler);
  router.get("/security/trends", getSecurityTrendsHandler);
  router.get("/security/findings", getSecurityFindingsHandler);

  router.get("/code-reviews/summary", getCodeReviewSummaryHandler);
  router.get("/code-reviews/trends", getCodeReviewTrendsHandler);

  return router;
}

export function createRepositoryAnalyticsRouter(): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/analytics", getRepositoryAnalyticsHandler);
  router.get("/analytics/history", getRepositoryAnalyticsHistoryHandler);

  return router;
}
