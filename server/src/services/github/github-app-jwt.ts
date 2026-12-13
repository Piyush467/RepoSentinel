import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

function normalizePemPrivateKey(rawKey: string): string {
  return rawKey.replace(/\\n/g, "\n").trim();
}

export function isGitHubAppConfigured(): boolean {
  return Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY);
}

/**
 * Generates a short-lived RS256 JWT (max 10 minutes per GitHub docs)
 * used strictly server-side to authenticate as a GitHub App.
 */
export function createGitHubAppJwt(
  options: {
    appId?: string;
    privateKey?: string;
    nowSeconds?: number;
  } = {},
): string {
  const appId = options.appId ?? env.GITHUB_APP_ID;
  const rawPrivateKey = options.privateKey ?? env.GITHUB_APP_PRIVATE_KEY;

  if (!appId || !rawPrivateKey) {
    throw new AppError({
      message:
        "GitHub App credentials (GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY) are not configured.",
      statusCode: 503,
      code: "GITHUB_APP_NOT_CONFIGURED",
    });
  }

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" }), "utf8").toString(
    "base64url",
  );
  const payload = Buffer.from(
    JSON.stringify({
      iat: now - 60,
      exp: now + 540,
      iss: appId,
    }),
    "utf8",
  ).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const pem = normalizePemPrivateKey(rawPrivateKey);

  try {
    const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput, "utf8"), pem);
    return `${signingInput}.${signature.toString("base64url")}`;
  } catch (error) {
    throw new AppError({
      message: `Failed to sign GitHub App JWT: ${error instanceof Error ? error.message : "Invalid RSA key"}`,
      statusCode: 500,
      code: "GITHUB_APP_JWT_SIGN_FAILED",
    });
  }
}
