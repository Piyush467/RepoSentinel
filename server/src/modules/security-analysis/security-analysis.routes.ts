import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import {
  getFindingDetailHandler,
  getQualitySummaryHandler,
  getScanDetailHandler,
  getSecuritySummaryHandler,
  listFindingsHandler,
  listScansHandler,
  triggerScanHandler,
  updateFindingStatusHandler,
} from "./security-analysis.controller.js";

export function createSecurityAnalysisRouter(): Router {
  const router = Router({ mergeParams: true });

  router.use(authenticate);

  router.post("/scans", triggerScanHandler);
  router.get("/scans", listScansHandler);
  router.get("/scans/:scanId", getScanDetailHandler);

  router.get("/findings", listFindingsHandler);
  router.get("/findings/:findingId", getFindingDetailHandler);
  router.patch("/findings/:findingId/status", updateFindingStatusHandler);

  router.get("/security/summary", getSecuritySummaryHandler);
  router.get("/quality/summary", getQualitySummaryHandler);

  return router;
}
