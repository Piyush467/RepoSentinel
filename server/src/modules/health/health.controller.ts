import type { Request, Response } from "express";
import type { ApiSuccessResponse, HealthCheckData } from "@reposentinel/shared";
import { getHealthStatus } from "./health.service.js";

export async function getHealthHandler(_req: Request, res: Response): Promise<void> {
  const health = await getHealthStatus();
  const httpStatus = health.status === "ok" ? 200 : 503;

  const responseBody: ApiSuccessResponse<HealthCheckData> = {
    status: "success",
    data: health,
    timestamp: health.timestamp,
  };

  res.status(httpStatus).json(responseBody);
}
