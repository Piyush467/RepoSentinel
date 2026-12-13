import type { ReportFormat, ReportType } from "@reposentinel/shared";
import { scrubSensitiveSecrets } from "../../services/ai/index.js";

export const MAX_EXPORT_ROWS = 500;
const FORMULA_TRIGGER_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);

export function scrubReportText(raw: string): string {
  return scrubSensitiveSecrets(raw)
    .replace(/\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{12,}/g, "[REDACTED_SECRET]")
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}/g, "[REDACTED_SECRET]")
    .replace(/\bgithub_pat_[0-9A-Za-z_]{20,}/g, "[REDACTED_SECRET]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_SECRET]")
    .replace(/\bglpat-[0-9A-Za-z_-]{16,}/g, "[REDACTED_SECRET]")
    .replace(
      /-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g,
      "[REDACTED_PRIVATE_KEY]",
    );
}

/**
 * Scrubs secret patterns, neutralizes spreadsheet formula injection (=, +, -, @, tab, CR),
 * and RFC-4180 escapes CSV cells.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const rawString = String(value).replace(/\r\n/g, "\n");
  const scrubbed = scrubReportText(rawString);

  const leadingTrimmed = scrubbed.replace(/^[ ]+/, "");
  const firstChar = leadingTrimmed.charAt(0);
  const needsFormulaGuard =
    FORMULA_TRIGGER_CHARS.has(scrubbed.charAt(0)) || FORMULA_TRIGGER_CHARS.has(firstChar);

  const safeText = needsFormulaGuard ? `'${scrubbed}` : scrubbed;

  if (
    safeText.includes(",") ||
    safeText.includes('"') ||
    safeText.includes("\n") ||
    safeText.includes("\r") ||
    needsFormulaGuard
  ) {
    return `"${safeText.replace(/"/g, '""')}"`;
  }

  return safeText;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const boundedRows = rows.slice(0, MAX_EXPORT_ROWS);
  const lines: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(",")];
  for (const row of boundedRows) {
    lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function buildSafeReportFilename(
  reportType: ReportType,
  format: ReportFormat,
  scopeSlug?: string | null,
): string {
  const typePart = reportType.toLowerCase().replace(/_/g, "-");
  const rawSlug = (scopeSlug ?? "workspace").toLowerCase().trim();
  const safeSlug =
    rawSlug
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/\.{2,}/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "workspace";
  const datePart = new Date().toISOString().slice(0, 10);
  const ext = format.toLowerCase();
  return `reposentinel-${typePart}-${safeSlug}-${datePart}.${ext}`;
}
