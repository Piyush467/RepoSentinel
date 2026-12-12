import type { CookieOptions, Response } from "express";
import { env } from "../config/env.js";

export const ACCESS_TOKEN_COOKIE_NAME = "rs_access_token";
export const REFRESH_TOKEN_COOKIE_NAME = "rs_refresh_token";

const ACCESS_COOKIE_MAX_AGE_MS = 15 * 60 * 1000;

function getBaseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
): void {
  const baseOptions = getBaseCookieOptions();
  const refreshMaxAgeMs = env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;

  res.cookie(ACCESS_TOKEN_COOKIE_NAME, tokens.accessToken, {
    ...baseOptions,
    path: "/",
    maxAge: ACCESS_COOKIE_MAX_AGE_MS,
  });

  res.cookie(REFRESH_TOKEN_COOKIE_NAME, tokens.refreshToken, {
    ...baseOptions,
    path: "/api/v1/auth",
    maxAge: refreshMaxAgeMs,
  });
}

export function clearAuthCookies(res: Response): void {
  const baseOptions = getBaseCookieOptions();

  res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, {
    ...baseOptions,
    path: "/",
  });

  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, {
    ...baseOptions,
    path: "/api/v1/auth",
  });
}
