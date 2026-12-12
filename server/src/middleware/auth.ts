import type { UserRole } from "@reposentinel/shared";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/app-error.js";
import { ACCESS_TOKEN_COOKIE_NAME } from "../utils/cookies.js";
import { verifyAccessToken } from "../utils/tokens.js";

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawToken = cookies?.[ACCESS_TOKEN_COOKIE_NAME];

  if (typeof rawToken !== "string" || rawToken.trim() === "") {
    next(
      new AppError({
        message: "Authentication required",
        statusCode: 401,
        code: "UNAUTHENTICATED",
      }),
    );
    return;
  }

  const decoded = verifyAccessToken(rawToken);
  if (!decoded) {
    next(
      new AppError({
        message: "Invalid or expired access token",
        statusCode: 401,
        code: "INVALID_ACCESS_TOKEN",
      }),
    );
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.sub },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      tokenVersion: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user || !user.isActive || user.tokenVersion !== decoded.tv) {
    next(
      new AppError({
        message: "Session is no longer valid",
        statusCode: 401,
        code: "SESSION_INVALID",
      }),
    );
    return;
  }

  req.user = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    tokenVersion: user.tokenVersion,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };

  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(
        new AppError({
          message: "Authentication required",
          statusCode: 401,
          code: "UNAUTHENTICATED",
        }),
      );
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError({
          message: "You do not have permission to perform this action",
          statusCode: 403,
          code: "FORBIDDEN",
        }),
      );
      return;
    }

    next();
  };
}
