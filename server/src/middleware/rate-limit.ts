import type { ApiErrorResponse } from "@reposentinel/shared";
import { rateLimit, type RateLimitRequestHandler } from "express-rate-limit";
import { env } from "../config/env.js";

export interface AuthRateLimitOptions {
  windowMs?: number;
  max?: number;
}

export function createAuthRateLimiter(options?: AuthRateLimitOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options?.windowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: options?.max ?? env.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      const payload: ApiErrorResponse = {
        status: "error",
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many authentication attempts. Please try again later.",
        timestamp: new Date().toISOString(),
        requestId: typeof res.locals.requestId === "string" ? res.locals.requestId : undefined,
      };
      res.status(429).json(payload);
    },
  });
}
