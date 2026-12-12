import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/app-error.js";

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(
    new AppError({
      message: `Route ${req.method} ${req.originalUrl} was not found`,
      statusCode: 404,
      code: "ROUTE_NOT_FOUND",
    }),
  );
}
