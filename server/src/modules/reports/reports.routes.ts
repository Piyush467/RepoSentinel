import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import { generateReportHandler } from "./reports.controller.js";

export function createReportsRouter(): Router {
  const router = Router();
  router.use(authenticate);

  router.post("/generate", generateReportHandler);

  return router;
}
