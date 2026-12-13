import { Router } from "express";
import { authenticate } from "../../middleware/index.js";
import { getAiHealthHandler } from "./ai.controller.js";

export function createAiRouter(): Router {
  const router = Router();

  router.use(authenticate);
  router.get("/health", getAiHealthHandler);

  return router;
}
