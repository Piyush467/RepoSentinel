import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { FindingConfidence, FindingSeverity } from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { assertStrictChildWithinBase } from "../repository-ingestion/storage.service.js";
import { maskSecretValue } from "./secret-scanner.service.js";
import type { NormalizedFindingDraft, ScannerExecutionResult } from "./types.js";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CANDIDATE_RULES_PATHS = [
  path.resolve(__dirname, "rules/reposentinel-oss.yml"),
  path.resolve(__dirname, "../../../src/services/security-analysis/rules/reposentinel-oss.yml"),
];
const BUILTIN_RULES_PATH =
  CANDIDATE_RULES_PATHS.find((candidate) => fs.existsSync(candidate)) ?? CANDIDATE_RULES_PATHS[0]!;

export type ExecFileFn = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; cwd?: string },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ExecFileFn = async (file, args, options) => {
  const result = await execFileAsync(file, args, {
    ...options,
    encoding: "utf8",
    windowsHide: true,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

interface RawSemgrepResult {
  check_id?: string;
  path?: string;
  start?: { line?: number; col?: number };
  end?: { line?: number; col?: number };
  extra?: {
    message?: string;
    severity?: string;
    lines?: string;
    metadata?: {
      cwe?: unknown;
      owasp?: unknown;
      confidence?: unknown;
      remediation?: unknown;
    };
  };
}

interface RawSemgrepJson {
  results?: RawSemgrepResult[];
  errors?: Array<{ message?: string; level?: string }>;
}

function mapSemgrepSeverity(rawSeverity: string | undefined): FindingSeverity {
  switch ((rawSeverity ?? "").toUpperCase()) {
    case "CRITICAL":
      return "CRITICAL";
    case "ERROR":
    case "HIGH":
      return "HIGH";
    case "WARNING":
    case "MEDIUM":
      return "MEDIUM";
    case "INFO":
    case "LOW":
      return "LOW";
    default:
      return "MEDIUM";
  }
}

function mapSemgrepConfidence(raw: unknown): FindingConfidence {
  if (typeof raw === "string") {
    const upper = raw.toUpperCase();
    if (upper === "HIGH") return "HIGH";
    if (upper === "LOW") return "LOW";
  }
  return "MEDIUM";
}

function sanitizeEvidenceLine(rawLines: string | undefined): string | null {
  if (!rawLines) return null;
  const trimmed = rawLines.trim();
  if (!trimmed || trimmed.toLowerCase() === "requires login") return null;

  // Mask common token/password patterns defensively so Semgrep snippets never leak credentials
  const redacted = trimmed.replace(
    /((?:AKIA|ASIA)[0-9A-Z]{16}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z\-_]{35})/g,
    (m) => maskSecretValue(m),
  );
  return redacted.length > 220 ? `${redacted.slice(0, 217)}...` : redacted;
}

function normalizeSemgrepRelativePath(rawPath: string, repositoryRootDir: string): string | null {
  const normalizedRoot = path.resolve(repositoryRootDir);
  const resolvedCandidate = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(normalizedRoot, rawPath);

  assertStrictChildWithinBase(normalizedRoot, resolvedCandidate);
  const rel = path.relative(normalizedRoot, resolvedCandidate).replace(/\\/g, "/");
  if (!rel || rel.startsWith("../")) {
    return null;
  }
  return rel;
}

export function parseSemgrepJsonOutput(
  rawJsonText: string,
  repositoryRootDir: string,
): { findings: NormalizedFindingDraft[]; fatalErrors: string[] } {
  let parsed: RawSemgrepJson;
  try {
    parsed = JSON.parse(rawJsonText) as RawSemgrepJson;
  } catch (error) {
    throw new Error(
      `Invalid JSON output from Semgrep: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const findings: NormalizedFindingDraft[] = [];
  const seenFingerprints = new Set<string>();

  for (const item of parsed.results ?? []) {
    if (!item.path || !item.check_id) continue;

    let relativePath: string | null = null;
    try {
      relativePath = normalizeSemgrepRelativePath(item.path, repositoryRootDir);
    } catch {
      continue;
    }
    if (!relativePath) continue;

    const startLine = Math.max(1, item.start?.line ?? 1);
    const startColumn = item.start?.col && item.start.col > 0 ? item.start.col : null;
    const endLine = item.end?.line && item.end.line >= startLine ? item.end.line : startLine;
    const endColumn = item.end?.col && item.end.col > 0 ? item.end.col : null;
    const maskedEvidence = sanitizeEvidenceLine(item.extra?.lines);

    const fingerprint = crypto
      .createHash("sha256")
      .update(
        `SEMGREP|${item.check_id}|${relativePath}|${startLine}:${startColumn ?? 0}|${maskedEvidence ?? ""}`,
      )
      .digest("hex")
      .slice(0, 40);

    if (seenFingerprints.has(fingerprint)) continue;
    seenFingerprints.add(fingerprint);

    const shortRuleTitle = item.check_id.split(".").pop() ?? item.check_id;
    const message = item.extra?.message?.trim() || "Semgrep static analysis rule triggered";

    findings.push({
      category: "SECURITY",
      severity: mapSemgrepSeverity(item.extra?.severity),
      title: `Semgrep: ${shortRuleTitle}`,
      description: message,
      ruleId: item.check_id,
      relativePath,
      startLine,
      startColumn,
      endLine,
      endColumn,
      maskedEvidence,
      fingerprint,
      confidence: mapSemgrepConfidence(item.extra?.metadata?.confidence),
      tool: "SEMGREP",
      remediation:
        typeof item.extra?.metadata?.remediation === "string"
          ? item.extra.metadata.remediation
          : null,
      metadata: {
        cwe: item.extra?.metadata?.cwe ?? null,
        owasp: item.extra?.metadata?.owasp ?? null,
      },
    });
  }

  const fatalErrors = (parsed.errors ?? [])
    .filter((e) => (e.level ?? "").toLowerCase() === "error" && typeof e.message === "string")
    .map((e) => e.message!.slice(0, 300));

  return { findings, fatalErrors };
}

export async function runSemgrepScanner(params: {
  repositoryRootDir: string;
  semgrepBin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  rulesConfigPath?: string;
  execFileImpl?: ExecFileFn;
}): Promise<ScannerExecutionResult> {
  const semgrepBin = params.semgrepBin ?? env.SEMGREP_BIN;
  const timeoutMs = params.timeoutMs ?? env.SEMGREP_TIMEOUT_MS;
  const maxOutputBytes = params.maxOutputBytes ?? env.SEMGREP_MAX_OUTPUT_MB * 1024 * 1024;
  const rulesPath = params.rulesConfigPath ?? BUILTIN_RULES_PATH;
  const execFileFn = params.execFileImpl ?? defaultExecFile;

  // 1. Detect whether Semgrep binary is available
  try {
    await execFileFn(semgrepBin, ["--version"], {
      timeout: 5000,
      maxBuffer: 256 * 1024,
    });
  } catch (error) {
    const nodeErr = error as NodeJS.ErrnoException;
    if (nodeErr?.code === "ENOENT") {
      return {
        status: "SKIPPED_UNAVAILABLE",
        findings: [],
        errorMessage: "Semgrep CLI binary is not installed in PATH; Semgrep stage skipped.",
      };
    }

    return {
      status: "FAILED",
      findings: [],
      errorMessage: `Semgrep version check failed: ${nodeErr?.message ?? String(error)}`,
    };
  }

  // 2. Run controlled Semgrep scan with shell interpolation disabled and bounded output
  const maxTargetBytes = env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
  const args = [
    "scan",
    "--config",
    rulesPath,
    "--json",
    "--quiet",
    "--no-git-ignore",
    "--disable-version-check",
    "--metrics=off",
    "--max-target-bytes",
    String(maxTargetBytes),
    params.repositoryRootDir,
  ];

  try {
    const { stdout } = await execFileFn(semgrepBin, args, {
      timeout: timeoutMs,
      maxBuffer: maxOutputBytes,
      cwd: params.repositoryRootDir,
    });

    const parsed = parseSemgrepJsonOutput(stdout, params.repositoryRootDir);
    if (parsed.findings.length === 0 && parsed.fatalErrors.length > 0) {
      return {
        status: "FAILED",
        findings: [],
        errorMessage: `Semgrep reported fatal scan errors: ${parsed.fatalErrors[0]}`,
      };
    }

    return {
      status: "COMPLETED",
      findings: parsed.findings,
    };
  } catch (error) {
    const errObj = error as NodeJS.ErrnoException & {
      killed?: boolean;
      stdout?: string;
      stderr?: string;
    };

    // Semgrep exits with code 1 in some setups when findings exist; inspect JSON stdout if present
    if (typeof errObj.stdout === "string" && errObj.stdout.trim().startsWith("{")) {
      try {
        const parsed = parseSemgrepJsonOutput(errObj.stdout, params.repositoryRootDir);
        return {
          status: "COMPLETED",
          findings: parsed.findings,
        };
      } catch {
        // Fall through to failure reporting
      }
    }

    if (errObj.killed || errObj.code === "ETIMEDOUT") {
      return {
        status: "FAILED",
        findings: [],
        errorMessage: `Semgrep timed out after ${timeoutMs}ms`,
      };
    }

    return {
      status: "FAILED",
      findings: [],
      errorMessage: `Semgrep execution failed: ${(errObj.message ?? String(error)).slice(0, 300)}`,
    };
  }
}
