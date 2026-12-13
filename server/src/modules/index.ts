import { Router } from "express";
import type { AuthRateLimitOptions } from "../middleware/index.js";
import { createAiRouter } from "./ai/ai.routes.js";
import { createGlobalAnalyticsRouter } from "./analytics/analytics.routes.js";
import { createAuthRouter } from "./auth/auth.routes.js";
import { createGitHubRouter } from "./github/github.routes.js";
import { healthRouter } from "./health/health.routes.js";
import { createReportsRouter } from "./reports/reports.routes.js";
import { createRepositoriesRouter } from "./repositories/repositories.routes.js";

export interface ApiRouterOptions {
  authRateLimitOptions?: AuthRateLimitOptions;
}

export function createApiV1Router(options?: ApiRouterOptions): Router {
  const router = Router();

  router.use("/health", healthRouter);
  router.use("/auth", createAuthRouter(options?.authRateLimitOptions));
  router.use("/repositories", createRepositoriesRouter());
  router.use("/ai", createAiRouter());
  router.use("/analytics", createGlobalAnalyticsRouter());
  router.use("/reports", createReportsRouter());
  router.use("/github", createGitHubRouter());

  return router;
}
