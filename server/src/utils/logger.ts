type LogLevel = "info" | "warn" | "error" | "debug";

const SENSITIVE_META_KEYS = new Set([
  "password",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "secret",
  "webhooksecret",
  "privatekey",
  "clientsecret",
  "codeverifier",
  "apikey",
]);

function sanitizeMetaValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[Truncated]";
  if (typeof value === "string") {
    return value
      .replace(
        /\b(gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/g,
        "[REDACTED_GITHUB_TOKEN]",
      )
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_AI_KEY]")
      .replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}\b/g, "[REDACTED_API_KEY]")
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
        "[REDACTED_PRIVATE_KEY]",
      )
      .replace(/Authorization:\s*Bearer\s+[^\s]+/gi, "Authorization: Bearer [REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetaValue(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_META_KEYS.has(k.toLowerCase().replace(/[_-]/g, ""))) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeMetaValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function formatLog(level: LogLevel, message: string, meta?: Record<string, unknown>): string {
  const timestamp = new Date().toISOString();
  const base = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
  if (!meta || Object.keys(meta).length === 0) {
    return base;
  }
  return `${base} ${JSON.stringify(sanitizeMetaValue(meta))}`;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    console.info(formatLog("info", message, meta));
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    console.warn(formatLog("warn", message, meta));
  },
  error(message: string, meta?: Record<string, unknown>): void {
    console.error(formatLog("error", message, meta));
  },
  debug(message: string, meta?: Record<string, unknown>): void {
    if (process.env.NODE_ENV !== "production") {
      console.debug(formatLog("debug", message, meta));
    }
  },
};
