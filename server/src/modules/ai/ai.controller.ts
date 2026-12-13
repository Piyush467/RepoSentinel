import type { AiHealthSummaryPayload, ApiSuccessResponse } from "@reposentinel/shared";
import type { Request, Response } from "express";
import { getAiProvidersHealthSummary } from "./ai.service.js";

export async function getAiHealthHandler(_req: Request, res: Response): Promise<void> {
  const health = await getAiProvidersHealthSummary();

  const responseBody: ApiSuccessResponse<AiHealthSummaryPayload> = {
    status: "success",
    data: health,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
