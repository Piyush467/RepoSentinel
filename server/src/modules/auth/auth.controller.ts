import type {
  ApiSuccessResponse,
  AuthUserPayload,
  ChangePasswordPayload,
  LogoutPayload,
} from "@reposentinel/shared";
import type { Request, Response } from "express";
import { AppError } from "../../utils/app-error.js";
import {
  clearAuthCookies,
  REFRESH_TOKEN_COOKIE_NAME,
  setAuthCookies,
} from "../../utils/cookies.js";
import {
  changeUserPassword,
  getAuthenticatedUserProfile,
  loginUser,
  logoutUserSession,
  refreshUserSession,
  registerUser,
} from "./auth.service.js";
import type { RequestMetadata } from "./auth.types.js";
import type { ChangePasswordInput, LoginInput, RegisterInput } from "./auth.validation.js";

function extractRequestMetadata(req: Request): RequestMetadata {
  const userAgentHeader = req.header("user-agent");
  return {
    userAgent: userAgentHeader ? userAgentHeader.slice(0, 512) : undefined,
    ipAddress: req.ip,
  };
}

function extractRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const rawToken = cookies?.[REFRESH_TOKEN_COOKIE_NAME];
  return typeof rawToken === "string" ? rawToken : undefined;
}

export async function registerHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as RegisterInput;
  const result = await registerUser(input, extractRequestMetadata(req));

  setAuthCookies(res, result.tokens);

  const responseBody: ApiSuccessResponse<AuthUserPayload> = {
    status: "success",
    data: { user: result.user },
    timestamp: new Date().toISOString(),
  };

  res.status(201).json(responseBody);
}

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const result = await loginUser(input, extractRequestMetadata(req));

  setAuthCookies(res, result.tokens);

  const responseBody: ApiSuccessResponse<AuthUserPayload> = {
    status: "success",
    data: { user: result.user },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const rawRefreshToken = extractRefreshCookie(req);

  try {
    const result = await refreshUserSession(rawRefreshToken, extractRequestMetadata(req));
    setAuthCookies(res, result.tokens);

    const responseBody: ApiSuccessResponse<AuthUserPayload> = {
      status: "success",
      data: { user: result.user },
      timestamp: new Date().toISOString(),
    };

    res.status(200).json(responseBody);
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const rawRefreshToken = extractRefreshCookie(req);
  const result = await logoutUserSession(rawRefreshToken);

  clearAuthCookies(res);

  const responseBody: ApiSuccessResponse<LogoutPayload> = {
    status: "success",
    data: result,
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError({
      message: "Authentication required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }

  const user = await getAuthenticatedUserProfile(req.user.id);

  const responseBody: ApiSuccessResponse<AuthUserPayload> = {
    status: "success",
    data: { user },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}

export async function changePasswordHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError({
      message: "Authentication required",
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }

  const input = req.body as ChangePasswordInput;
  const result = await changeUserPassword(req.user.id, input, extractRequestMetadata(req));

  setAuthCookies(res, result.tokens);

  const responseBody: ApiSuccessResponse<ChangePasswordPayload> = {
    status: "success",
    data: { passwordChanged: true },
    timestamp: new Date().toISOString(),
  };

  res.status(200).json(responseBody);
}
