import { Router } from "express";
import { getHealthHandler } from "./health.controller.js";

const healthRouter = Router();

healthRouter.get("/", getHealthHandler);

export { healthRouter };
