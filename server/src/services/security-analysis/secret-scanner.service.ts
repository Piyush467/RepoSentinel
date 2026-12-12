import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { FindingConfidence, FindingSeverity } from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { assertStrictChildWithinBase } from "../repository-ingestion/storage.service.js";
import type { NormalizedFindingDraft, ScannerExecutionResult } from "./types.js";

export interface SecretScanFileInput {
  relativePath: string;
  absolutePath?: string;
  content?: string;
}

interface SecretRule {
  id: string;
  title: string;
  description: string;
  remediation: string;
  severity: FindingSeverity;
  confidence: FindingConfidence;
  pattern: RegExp;
  secretGroupIndex: number;
  validateMatch?: (secret: string, fullLine: string, relativePath: string) => boolean;
}

const PLACEHOLDER_TERMS = [
  "example",
  "sample",
  "dummy",
  "placeholder",
  "replace-with",
  "replace_with",
  "changeme",
  "your_",
  "your-",
  "<your",
  "test_secret",
  "fake_secret",
  "not_a_real",
  "undefined",
  "null",
];

function computeShannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function isLikelyPlaceholderOrRef(secret: string, fullLine: string): boolean {
  const lower = secret.toLowerCase();
  const lowerLine = fullLine.toLowerCase();

  if (PLACEHOLDER_TERMS.some((term) => lower.includes(term))) {
    return true;
  }

  // Repeated characters like "xxxxxxxxxxxx" or "000000000000"
  if (/^(.)\1{5,}$/.test(secret)) {
    return true;
  }

  // Template / env interpolation references
  if (
    secret.startsWith("${") ||
    secret.startsWith("{{") ||
    secret.startsWith("process.env.") ||
    secret.startsWith("os.environ") ||
    /env\.[A-Z0-9_]+/.test(secret)
  ) {
    return true;
  }

  // Password hash strings (bcrypt) should not be flagged as hardcoded passwords
  if (/^\$2[aby]\$\d{2}\$/.test(secret)) {
    return true;
  }

  // Test fixtures marked explicitly as mock/placeholder labels in line comments
  if (lowerLine.includes("redacted") || lowerLine.includes("****")) {
    return true;
  }

  return false;
}

function isValidJwtStructure(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0]) return false;
  try {
    const padded = parts[0].replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(padded, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as Record<string, unknown>;
    return typeof parsed === "object" && parsed !== null && typeof parsed.alg === "string";
  } catch {
    return false;
  }
}

export function maskSecretValue(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.includes("BEGIN") && trimmed.includes("PRIVATE KEY")) {
    return "[REDACTED_PRIVATE_KEY_HEADER]";
  }
  if (trimmed.length <= 8) {
    return "********";
  }
  const visiblePrefix = Math.min(4, Math.floor(trimmed.length / 4));
  const visibleSuffix = Math.min(2, Math.floor(trimmed.length / 6));
  const prefix = trimmed.slice(0, visiblePrefix);
  const suffix = visibleSuffix > 0 ? trimmed.slice(trimmed.length - visibleSuffix) : "";
  return `${prefix}****${suffix}`;
}

export function maskLineWithSecret(line: string, rawSecret: string): string {
  const masked = maskSecretValue(rawSecret);
  const safeLine = line.replace(rawSecret, masked).trim();
  return safeLine.length > 160 ? `${safeLine.slice(0, 157)}...` : safeLine;
}

function buildSecretFingerprint(
  ruleId: string,
  relativePath: string,
  startLine: number,
  rawSecret: string,
): string {
  // Hash normalized secret one-way inside fingerprint so deduplication is stable without storing raw secrets
  const secretDigest = crypto.createHash("sha256").update(rawSecret).digest("hex").slice(0, 16);
  return crypto
    .createHash("sha256")
    .update(`SECRET|${ruleId}|${relativePath}|${startLine}|${secretDigest}`)
    .digest("hex")
    .slice(0, 40);
}

const SECRET_RULES: SecretRule[] = [
  {
    id: "secret.aws-access-key-id",
    title: "Hardcoded AWS Access Key ID",
    description: "An AWS IAM access key identifier pattern (AKIA/ASIA) was matched in source.",
    remediation:
      "Revoke the access key in AWS IAM and inject credentials via environment variables or IAM roles.",
    severity: "CRITICAL",
    confidence: "HIGH",
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    secretGroupIndex: 1,
    validateMatch: (secret, line) => !isLikelyPlaceholderOrRef(secret, line),
  },
  {
    id: "secret.github-token",
    title: "Hardcoded GitHub Access Token",
    description:
      "A GitHub personal access or OAuth token prefix (ghp_/gho_/github_pat_) was detected.",
    remediation:
      "Revoke the token in GitHub Settings -> Developer Settings and replace it with a runtime secret.",
    severity: "CRITICAL",
    confidence: "HIGH",
    pattern: /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,})\b/g,
    secretGroupIndex: 1,
    validateMatch: (secret, line) => !isLikelyPlaceholderOrRef(secret, line),
  },
  {
    id: "secret.private-key-header",
    title: "Private Key Material Embedded in Source",
    description: "A PEM private key header block was found in repository files.",
    remediation:
      "Remove private key files/literals from version control, rotate the key pair, and load keys from a secrets store.",
    severity: "CRITICAL",
    confidence: "HIGH",
    pattern: /(-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----)/g,
    secretGroupIndex: 1,
  },
  {
    id: "secret.stripe-live-key",
    title: "Hardcoded Stripe Secret Key",
    description: "A Stripe live secret API key prefix (sk_live_) was detected.",
    remediation:
      "Roll the key in the Stripe dashboard and configure it strictly via server environment variables.",
    severity: "CRITICAL",
    confidence: "HIGH",
    pattern: /\b(sk_live_[0-9A-Za-z]{16,})\b/g,
    secretGroupIndex: 1,
  },
  {
    id: "secret.slack-token",
    title: "Hardcoded Slack Token",
    description: "A Slack bot/user/app token pattern (xox*) was found.",
    remediation: "Revoke the Slack workspace token and store it in secret configuration.",
    severity: "HIGH",
    confidence: "HIGH",
    pattern: /\b(xox[baprs]-[0-9A-Za-z-]{12,})\b/g,
    secretGroupIndex: 1,
  },
  {
    id: "secret.google-api-key",
    title: "Hardcoded Google API Key",
    description:
      "A Google Cloud / Gemini API key pattern (AIza...) was found in repository source.",
    remediation:
      "Restrict or regenerate the API key in Google Cloud Console and inject it via GEMINI_API_KEY.",
    severity: "HIGH",
    confidence: "HIGH",
    pattern: /\b(AIza[0-9A-Za-z\-_]{35})\b/g,
    secretGroupIndex: 1,
  },
  {
    id: "secret.sendgrid-api-key",
    title: "Hardcoded SendGrid API Key",
    description: "A SendGrid API key pattern (SG.*) was detected.",
    remediation: "Delete and regenerate the SendGrid API key and load it from environment config.",
    severity: "HIGH",
    confidence: "HIGH",
    pattern: /\b(SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b/g,
    secretGroupIndex: 1,
  },
  {
    id: "secret.db-connection-string-credentials",
    title: "Database Connection URI with Embedded Credentials",
    description: "A database or broker URI contains an inline non-placeholder password.",
    remediation:
      "Remove embedded passwords from connection strings in source files and parameterize via environment variables.",
    severity: "HIGH",
    confidence: "HIGH",
    pattern:
      /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s:'"@]+:([^\s@'"`]{4,})@[^\s'"`]+/gi,
    secretGroupIndex: 1,
    validateMatch: (secret, line) => {
      if (isLikelyPlaceholderOrRef(secret, line)) return false;
      // Ignore obvious local docker-compose defaults documented in setup guides or test files if marked _dev_password
      if (secret === "reposentinel_dev_password") return false;
      return true;
    },
  },
  {
    id: "secret.jwt-token-literal",
    title: "Hardcoded JSON Web Token (JWT) Literal",
    description:
      "A compact base64url JWT with a valid JSON JOSE header appears hardcoded in source.",
    remediation:
      "Remove hardcoded bearer tokens from source files and issue short-lived tokens dynamically.",
    severity: "MEDIUM",
    confidence: "MEDIUM",
    pattern: /\b(eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g,
    secretGroupIndex: 1,
    validateMatch: (secret, line) =>
      !isLikelyPlaceholderOrRef(secret, line) && isValidJwtStructure(secret),
  },
  {
    id: "secret.password-assignment",
    title: "Suspected Hardcoded Password Assignment",
    description:
      "A literal string is assigned to a password-like variable or configuration property.",
    remediation:
      "Move credentials out of source code into environment variables or a secret manager.",
    severity: "HIGH",
    confidence: "MEDIUM",
    pattern:
      /\b(?:password|passwd|pwd|db_password|admin_password|root_password)\b\s*[:=]\s*["'`]([^"'`\n]{6,120})["'`]/gi,
    secretGroupIndex: 1,
    validateMatch: (secret, line, relPath) => {
      if (isLikelyPlaceholderOrRef(secret, line)) return false;
      if (relPath.endsWith(".md")) return false;
      if (/\s/.test(secret) && secret.length < 12) return false;
      return computeShannonEntropy(secret) >= 2.2;
    },
  },
  {
    id: "secret.generic-api-key-assignment",
    title: "Suspected Hardcoded API Key or Secret Assignment",
    description:
      "A high-entropy string literal is assigned to an API key, signing secret, or token identifier.",
    remediation:
      "Verify whether this literal is a credential, rotate it if real, and load secrets via runtime config.",
    severity: "MEDIUM",
    confidence: "MEDIUM",
    pattern:
      /\b(?:api_?key|secret_?key|client_?secret|jwt_?secret|access_?token|auth_?token|private_?key|signing_?secret|aws_?secret_?access_?key)\b\s*[:=]\s*["'`]([A-Za-z0-9_\-./+=]{12,160})["'`]/gi,
    secretGroupIndex: 1,
    validateMatch: (secret, line) => {
      if (isLikelyPlaceholderOrRef(secret, line)) return false;
      return computeShannonEntropy(secret) >= 2.8;
    },
  },
];

export function scanTextContentForSecrets(
  relativePath: string,
  content: string,
): NormalizedFindingDraft[] {
  const findings: NormalizedFindingDraft[] = [];
  const seenFingerprints = new Set<string>();
  const lines = content.split(/\r\n|\r|\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const lineNumber = i + 1;
    if (!line || line.length > 4000) continue;

    for (const rule of SECRET_RULES) {
      rule.pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.pattern.exec(line)) !== null) {
        const rawSecret = match[rule.secretGroupIndex];
        if (!rawSecret) continue;
        if (rule.validateMatch && !rule.validateMatch(rawSecret, line, relativePath)) {
          continue;
        }

        const fingerprint = buildSecretFingerprint(rule.id, relativePath, lineNumber, rawSecret);
        if (seenFingerprints.has(fingerprint)) {
          continue;
        }
        seenFingerprints.add(fingerprint);

        const maskedEvidence = maskLineWithSecret(line, rawSecret);
        const startColumn = match.index + 1;
        const endColumn = startColumn + match[0].length;

        findings.push({
          category: "SECRET",
          severity: rule.severity,
          title: rule.title,
          description: rule.description,
          ruleId: rule.id,
          relativePath,
          startLine: lineNumber,
          startColumn,
          endLine: lineNumber,
          endColumn,
          maskedEvidence,
          fingerprint,
          confidence: rule.confidence,
          tool: "SECRET_SCANNER",
          remediation: rule.remediation,
          metadata: {
            matchConfidenceLabel:
              rule.confidence === "HIGH" ? "CONFIRMED_PATTERN" : "SUSPECTED_CREDENTIAL",
            maskedSecretPreview: maskSecretValue(rawSecret),
          },
        });
      }
    }
  }

  return findings;
}

export async function runSecretScannerOnFiles(params: {
  repositoryRootDir: string;
  files: Array<{ relativePath: string }>;
  maxFileBytes?: number;
}): Promise<ScannerExecutionResult> {
  const maxFileBytes = params.maxFileBytes ?? env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
  const findings: NormalizedFindingDraft[] = [];
  const seenFingerprints = new Set<string>();

  try {
    for (const file of params.files) {
      const fullPath = path.join(params.repositoryRootDir, file.relativePath);
      assertStrictChildWithinBase(params.repositoryRootDir, fullPath);

      let stats;
      try {
        stats = await fs.lstat(fullPath);
      } catch {
        continue;
      }

      if (stats.isSymbolicLink() || !stats.isFile() || stats.size > maxFileBytes) {
        continue;
      }

      const buffer = await fs.readFile(fullPath);
      // Skip binary buffers containing null bytes
      if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) {
        continue;
      }

      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        continue;
      }

      const fileFindings = scanTextContentForSecrets(file.relativePath, text);
      for (const finding of fileFindings) {
        if (!seenFingerprints.has(finding.fingerprint)) {
          seenFingerprints.add(finding.fingerprint);
          findings.push(finding);
        }
      }
    }

    return {
      status: "COMPLETED",
      findings,
    };
  } catch (error) {
    return {
      status: "FAILED",
      findings: [],
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}
