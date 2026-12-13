import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  cancelCodeReviewHandler,
  createCodeReviewHandler,
  generatePatchHandler,
  getCodeReviewDetailHandler,
  getPatchDetailHandler,
  listCodeReviewsHandler,
  listRefactoringRecommendationsHandler,
  listReviewFindingsHandler,
  runChangeImpactHandler,
  updateReviewFindingStatusHandler,
  validatePatchHandler,
} from "./code-review.controller.js";

export function createCodeReviewRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);

  router.post("/code-reviews", createCodeReviewHandler);
  router.get("/code-reviews", listCodeReviewsHandler);
  router.get("/code-reviews/:reviewId", getCodeReviewDetailHandler);
  router.post("/code-reviews/:reviewId/cancel", cancelCodeReviewHandler);

  router.get("/code-reviews/:reviewId/findings", listReviewFindingsHandler);
  router.patch(
    "/code-reviews/:reviewId/findings/:findingId/status",
    updateReviewFindingStatusHandler,
  );
  router.get("/code-reviews/:reviewId/recommendations", listRefactoringRecommendationsHandler);
  router.post("/code-reviews/:reviewId/patches", generatePatchHandler);

  router.get("/patches/:patchId", getPatchDetailHandler);
  router.post("/patches/:patchId/validate", validatePatchHandler);

  router.post("/impact-analysis", runChangeImpactHandler);

  return router;
}
