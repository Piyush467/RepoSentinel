import path from "node:path";
import { scanTextContentForSecrets } from "../../security-analysis/secret-scanner.service.js";

const SENSITIVE_BASENAMES = new Set([
  ".env",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".htpasswd",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials.json",
  "secrets.json",
  "secrets.yml",
  "secrets.yaml",
]);

const SENSITIVE_EXTENSIONS = new Set([
  ".pem",
  ".key",
  ".p12",
  ".pfx",
  ".crt",
  ".cer",
  ".der",
  ".jks",
  ".keystore",
  ".ppk",
]);

export interface ExistingSecretHint {
  ruleId: string;
  startLine: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

export function isSensitiveFilePath(relativePath: string): {
  sensitive: boolean;
  reason?: string;
} {
  const posix = relativePath.replace(/\\/g, "/");
  const lowerBase = path.posix.basename(posix).toLowerCase();
  const ext = path.posix.extname(lowerBase);

  if (SENSITIVE_BASENAMES.has(lowerBase) || lowerBase.startsWith(".env.")) {
    // Allow .env.example cleanly since it contains documented placeholders rather than secrets
    if (lowerBase === ".env.example" || lowerBase === ".env.sample") {
      return { sensitive: false };
    }
    return {
      sensitive: true,
      reason: `Excluded sensitive configuration or credential file (${lowerBase})`,
    };
  }

  if (SENSITIVE_EXTENSIONS.has(ext)) {
    return {
      sensitive: true,
      reason: `Excluded cryptographic key or certificate file (${ext})`,
    };
  }

  if (lowerBase.includes("service-account") && ext === ".json") {
    return {
      sensitive: true,
      reason: "Excluded service-account JSON file",
    };
  }

  return { sensitive: false };
}

export function sanitizeSourceTextForRag(params: {
  relativePath: string;
  content: string;
  confirmedSecretFindings?: ExistingSecretHint[];
}): {
  excluded: boolean;
  reason?: string;
  sanitizedContent: string;
  redactedLineCount: number;
} {
  const pathCheck = isSensitiveFilePath(params.relativePath);
  if (pathCheck.sensitive) {
    return {
      excluded: true,
      reason: pathCheck.reason,
      sanitizedContent: "",
      redactedLineCount: 0,
    };
  }

  const liveSecretFindings = scanTextContentForSecrets(params.relativePath, params.content);
  const existingSecrets = params.confirmedSecretFindings ?? [];

  const hasPrivateKey =
    liveSecretFindings.some((f) => f.ruleId === "secret.private-key-header") ||
    existingSecrets.some((f) => f.ruleId === "secret.private-key-header");

  if (hasPrivateKey) {
    return {
      excluded: true,
      reason: "Excluded file containing private key PEM material",
      sanitizedContent: "",
      redactedLineCount: 0,
    };
  }

  const highConfidenceCount = liveSecretFindings.filter((f) => f.confidence === "HIGH").length;
  if (highConfidenceCount >= 3) {
    return {
      excluded: true,
      reason: `Excluded file with ${highConfidenceCount} high-confidence credential matches`,
      sanitizedContent: "",
      redactedLineCount: 0,
    };
  }

  const linesToRedact = new Set<number>();
  for (const f of liveSecretFindings) {
    linesToRedact.add(f.startLine);
  }
  for (const f of existingSecrets) {
    linesToRedact.add(f.startLine);
  }

  if (linesToRedact.size === 0) {
    return {
      excluded: false,
      sanitizedContent: params.content,
      redactedLineCount: 0,
    };
  }

  const lines = params.content.split(/\r\n|\r|\n/);
  let redactedLineCount = 0;
  for (const lineNum of linesToRedact) {
    const idx = lineNum - 1;
    if (idx >= 0 && idx < lines.length) {
      lines[idx] = "[REDACTED_CREDENTIAL_LINE]";
      redactedLineCount += 1;
    }
  }

  return {
    excluded: false,
    sanitizedContent: lines.join("\n"),
    redactedLineCount,
  };
}
