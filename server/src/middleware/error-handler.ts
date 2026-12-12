import type { NextFunction, Request, Response } from "express";
import type { ApiErrorResponse } from "@reposentinel/shared";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/app-error.js";
import { logger } from "../utils/logger.js";

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;
  const timestamp = new Date().toISOString();

  if (err instanceof AppError) {
    const payload: ApiErrorResponse = {
      status: "error",
      code: err.code,
      message: err.message,
      details: err.details,
      timestamp,
      requestId,
    };

    if (err.statusCode >= 500) {
      logger.error(err.message, { code: err.code, path: req.originalUrl, requestId });
    }

    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    const payload: ApiErrorResponse = {
      status: "error",
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      details: err.issues.map((issue) => ({
        field: issue.path.join(".") || undefined,
        message: issue.message,
      })),
      timestamp,
      requestId,
    };

    res.status(400).json(payload);
    return;
  }

  const errorMessage = err instanceof Error ? err.message : "Unexpected internal server error";
  logger.error("Unhandled server error", {
    message: errorMessage,
    path: req.originalUrl,
    requestId,
    stack: err instanceof Error ? err.stack : undefined,
  });

  const payload: ApiErrorResponse = {
    status: "error",
    code: "INTERNAL_SERVER_ERROR",
    message: env.NODE_ENV === "production" ? "An unexpected error occurred" : errorMessage,
    timestamp,
    requestId,
  };

  res.status(500).json(payload);
}
