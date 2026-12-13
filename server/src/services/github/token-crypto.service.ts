import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

export interface EncryptedSecretPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

const KEY_BYTE_LENGTH = 32;
const IV_BYTE_LENGTH = 12;

function decodeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const base64Buf = Buffer.from(trimmed, "base64");
  if (base64Buf.length === KEY_BYTE_LENGTH) {
    return base64Buf;
  }

  // Fallback for utf8 passphrase-like config values during dev (hashed deterministically to 32 bytes)
  if (trimmed.length >= 32) {
    return crypto.createHash("sha256").update(trimmed, "utf8").digest();
  }

  throw new AppError({
    message:
      "GITHUB_TOKEN_ENCRYPTION_KEY must be a 32-byte hex (64 chars) or base64 key. Generate with: openssl rand -hex 32",
    statusCode: 500,
    code: "GITHUB_ENCRYPTION_KEY_INVALID",
  });
}

function getKeyRing(): Map<number, Buffer> {
  const keys = new Map<number, Buffer>();
  if (env.GITHUB_TOKEN_ENCRYPTION_KEY) {
    keys.set(env.GITHUB_TOKEN_KEY_VERSION, decodeKeyMaterial(env.GITHUB_TOKEN_ENCRYPTION_KEY));
  }

  if (env.GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS) {
    for (const entry of env.GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS.split(",")) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const match = /^v?(\d+):(.+)$/.exec(trimmed);
      if (match && match[1] && match[2]) {
        const version = Number.parseInt(match[1], 10);
        if (!keys.has(version)) {
          keys.set(version, decodeKeyMaterial(match[2]));
        }
      } else if (!keys.has(1)) {
        keys.set(1, decodeKeyMaterial(trimmed));
      }
    }
  }

  return keys;
}

export function isTokenEncryptionConfigured(): boolean {
  return Boolean(env.GITHUB_TOKEN_ENCRYPTION_KEY && env.GITHUB_TOKEN_ENCRYPTION_KEY.length >= 32);
}

export function encryptGitHubSecret(plaintext: string, aad?: string): EncryptedSecretPayload {
  const keyRing = getKeyRing();
  const keyVersion = env.GITHUB_TOKEN_KEY_VERSION;
  const key = keyRing.get(keyVersion);

  if (!key) {
    throw new AppError({
      message: "GitHub token encryption key is not configured on the server.",
      statusCode: 503,
      code: "GITHUB_ENCRYPTION_NOT_CONFIGURED",
    });
  }

  const iv = crypto.randomBytes(IV_BYTE_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion,
  };
}

export function decryptGitHubSecret(payload: EncryptedSecretPayload, aad?: string): string {
  const keyRing = getKeyRing();
  const key = keyRing.get(payload.keyVersion);

  if (!key) {
    throw new AppError({
      message: `No decryption key available for token key version v${payload.keyVersion}.`,
      statusCode: 500,
      code: "GITHUB_DECRYPTION_KEY_MISSING",
    });
  }

  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(payload.iv, "base64"));
    decipher.setAuthTag(Buffer.from(payload.authTag, "base64"));
    if (aad) {
      decipher.setAAD(Buffer.from(aad, "utf8"));
    }

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.ciphertext, "base64")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new AppError({
      message: "Failed to decrypt stored GitHub credential.",
      statusCode: 500,
      code: "GITHUB_TOKEN_DECRYPT_FAILED",
    });
  }
}

export function hashOAuthState(state: string): string {
  return crypto.createHash("sha256").update(state, "utf8").digest("hex");
}

export function createPkceChallenge(codeVerifier: string): string {
  return crypto.createHash("sha256").update(codeVerifier, "utf8").digest("base64url");
}

export function redactGitHubSecrets(text: string): string {
  return text
    .replace(
      /\b(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g,
      "[REDACTED_GITHUB_TOKEN]",
    )
    .replace(/Bearer\s+[A-Za-z0-9._-]{12,}/gi, "Bearer [REDACTED]");
}
