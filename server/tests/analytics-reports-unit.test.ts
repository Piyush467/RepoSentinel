import { describe, expect, it } from "vitest";
import { analyticsFilterQuerySchema, generateReportRequestSchema } from "@reposentinel/shared";
import {
  computeRepositoryHealthScore,
  formatPeriodBucket,
  type RepositoryHealthInput,
} from "../src/modules/analytics/analytics.metrics.js";
import { renderReportPdfBuffer } from "../src/modules/reports/report-pdf.service.js";
import {
  buildCsvDocument,
  buildSafeReportFilename,
  MAX_EXPORT_ROWS,
  sanitizeCsvCell,
} from "../src/modules/reports/report-sanitizer.js";

function makeBaseHealthInput(
  overrides: Partial<RepositoryHealthInput> = {},
): RepositoryHealthInput {
  return {
    repositoryId: "repo-1",
    repositoryName: "sample-repo",
    fullName: "owner/sample-repo",
    ingestionStatus: "COMPLETED",
    codeIntelligenceStatus: "COMPLETED",
    securityScanStatus: "COMPLETED",
    ragIndexStatus: "COMPLETED",
    updatedAt: new Date("2026-12-13T10:00:00.000Z"),
    hasCompletedSecurityScan: true,
    hasCompletedCodeReview: true,
    openSecurityBySeverity: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 },
    qualitySummary: {
      measuredFiles: 10,
      avgMaintainabilityIndex: 92,
      highComplexityFiles: 0,
      totalDuplicateBlocks: 0,
    },
    codeIntelSummary: {
      hasAnalysis: true,
      totalDependencies: 20,
      unresolvedDependencies: 0,
      cycleCount: 0,
    },
    openReviewBySeverity: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 },
    ...overrides,
  };
}

describe("Part 10 Analytics Metrics, Validation & Report Sanitization Units", () => {
  it("returns INSUFFICIENT_DATA ('Not enough data') when ingestion is incomplete or no analysis domain exists", () => {
    const noAnalyses = computeRepositoryHealthScore(
      makeBaseHealthInput({
        codeIntelligenceStatus: null,
        securityScanStatus: null,
        ragIndexStatus: null,
        hasCompletedSecurityScan: false,
        hasCompletedCodeReview: false,
        qualitySummary: {
          measuredFiles: 0,
          avgMaintainabilityIndex: null,
          highComplexityFiles: 0,
          totalDuplicateBlocks: 0,
        },
        codeIntelSummary: {
          hasAnalysis: false,
          totalDependencies: 0,
          unresolvedDependencies: 0,
          cycleCount: 0,
        },
      }),
    );

    expect(noAnalyses.status).toBe("INSUFFICIENT_DATA");
    expect(noAnalyses.band).toBe("INSUFFICIENT_DATA");
    expect(noAnalyses.score).toBeNull();
    expect(noAnalyses.label).toBe("Not enough data");

    const pendingIngestion = computeRepositoryHealthScore(
      makeBaseHealthInput({ ingestionStatus: "INDEXING_FILES" }),
    );
    expect(pendingIngestion.status).toBe("INSUFFICIENT_DATA");
    expect(pendingIngestion.score).toBeNull();
  });

  it("computes deterministic weighted repository health scores and itemized deductions", () => {
    const clean = computeRepositoryHealthScore(makeBaseHealthInput());
    expect(clean.status).toBe("SCORED");
    expect(clean.band).toBe("HEALTHY");
    expect(clean.score).toBe(98); // (100*35 + 92*25 + 100*20 + 100*20) / 100 = 98
    expect(clean.analysisCoveragePercent).toBe(100);

    const risky = computeRepositoryHealthScore(
      makeBaseHealthInput({
        openSecurityBySeverity: { CRITICAL: 2, HIGH: 2, MEDIUM: 1, LOW: 0 },
        qualitySummary: {
          measuredFiles: 10,
          avgMaintainabilityIndex: 65,
          highComplexityFiles: 3,
          totalDuplicateBlocks: 4,
        },
        codeIntelSummary: {
          hasAnalysis: true,
          totalDependencies: 10,
          unresolvedDependencies: 3,
          cycleCount: 2,
        },
        openReviewBySeverity: { CRITICAL: 1, HIGH: 1, MEDIUM: 0, LOW: 0 },
      }),
    );

    expect(risky.status).toBe("SCORED");
    expect(risky.band).toBe("ATTENTION");
    expect(risky.score).not.toBeNull();
    expect(risky.score!).toBeLessThan(60);
    expect(risky.factors.every((f) => f.available)).toBe(true);
    expect(risky.factors[0]!.deductions.length).toBeGreaterThanOrEqual(2);
    expect(risky.disclaimer).toContain("Estimated composite indicator");
  });

  it("re-normalizes health score weights across only available analysis domains", () => {
    const secOnly = computeRepositoryHealthScore(
      makeBaseHealthInput({
        codeIntelligenceStatus: null,
        ragIndexStatus: null,
        hasCompletedCodeReview: false,
        qualitySummary: {
          measuredFiles: 0,
          avgMaintainabilityIndex: null,
          highComplexityFiles: 0,
          totalDuplicateBlocks: 0,
        },
        codeIntelSummary: {
          hasAnalysis: false,
          totalDependencies: 0,
          unresolvedDependencies: 0,
          cycleCount: 0,
        },
        openSecurityBySeverity: { CRITICAL: 1, HIGH: 0, MEDIUM: 0, LOW: 0 }, // 100 - 18 = 82
      }),
    );

    expect(secOnly.status).toBe("SCORED");
    expect(secOnly.score).toBe(82);
    expect(secOnly.band).toBe("HEALTHY");
    expect(secOnly.missingSignals).toContain("Code Intelligence (AST & Graph)");
  });

  it("formats UTC time buckets cleanly for day, week, and month intervals", () => {
    const wednesday = new Date("2026-12-09T15:30:00.000Z"); // Wed -> Monday is 2026-12-07
    expect(formatPeriodBucket(wednesday, "day")).toBe("2026-12-09");
    expect(formatPeriodBucket(wednesday, "week")).toBe("2026-12-07");
    expect(formatPeriodBucket(wednesday, "month")).toBe("2026-12-01");
  });

  it("rejects inverted or >365-day date filters and unsupported PDF types", () => {
    const inverted = analyticsFilterQuerySchema.safeParse({
      from: "2026-12-10T00:00:00.000Z",
      to: "2026-12-01T00:00:00.000Z",
    });
    expect(inverted.success).toBe(false);

    const tooWide = analyticsFilterQuerySchema.safeParse({
      from: "2025-01-01T00:00:00.000Z",
      to: "2026-12-01T00:00:00.000Z",
    });
    expect(tooWide.success).toBe(false);

    const badReport = generateReportRequestSchema.safeParse({
      reportType: "REFACTORING_RECOMMENDATIONS",
      format: "PDF",
    });
    expect(badReport.success).toBe(false);
  });

  it("sanitizes CSV cells against formula injection, escapes quotes/commas/newlines, scrubs secrets, and caps rows", () => {
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
    expect(sanitizeCsvCell("+SUM(A1:A2)")).toBe(`"'+SUM(A1:A2)"`);
    expect(sanitizeCsvCell("-10+20")).toBe(`"'-10+20"`);
    expect(sanitizeCsvCell("@IMPORTXML()")).toBe(`"'@IMPORTXML()"`);
    expect(sanitizeCsvCell("  =1+1")).toBe(`"'  =1+1"`);
    expect(sanitizeCsvCell('Quote "here", and\nnewline')).toBe('"Quote ""here"", and\nnewline"');
    const syntheticStripeCsvToken = `${["sk", "live"].join("_")}_51AbcDefGhIjKlMnOpQrStUvWx`;
    const scrubbedCsvSecret = sanitizeCsvCell(syntheticStripeCsvToken);
    expect(scrubbedCsvSecret).toBe("[REDACTED_SECRET]");
    expect(scrubbedCsvSecret).not.toContain(syntheticStripeCsvToken);

    const hugeRows = Array.from({ length: MAX_EXPORT_ROWS + 50 }, (_, idx) => [idx]);
    const csv = buildCsvDocument(["Index"], hugeRows);
    const lineCount = csv.trim().split("\n").length;
    expect(lineCount).toBe(1 + MAX_EXPORT_ROWS);

    const safeName = buildSafeReportFilename("SECURITY", "CSV", "../../evil repo/name?*.exe");
    expect(safeName).not.toContain("..");
    expect(safeName).not.toContain("/");
    expect(safeName.endsWith(".csv")).toBe(true);
  });

  it("renders a valid PDF document buffer containing metadata without secret leakage", async () => {
    const syntheticStripePdfToken = `${["sk", "live"].join("_")}_51SyntheticSecretValue123456`;
    const pdf = await renderReportPdfBuffer({
      title: "Unit Test Intelligence Report",
      subtitle: "owner/sample-repo",
      scopeLabel: "COMBINED_INTELLIGENCE",
      generatedAtIso: "2026-12-13T12:00:00.000Z",
      executiveSummary: [
        `Repository analyzed cleanly with secret ${syntheticStripePdfToken} scrubbed.`,
      ],
      sections: [
        {
          heading: "Metrics Overview",
          metrics: [{ label: "Health Score", value: "90/100" }],
          bullets: ["Verified finding on src/auth.ts:L10"],
        },
      ],
    });

    expect(pdf.subarray(0, 7).toString("latin1")).toBe("%PDF-1.");
    expect(pdf.length).toBeGreaterThan(800);
    expect(pdf.toString("latin1")).not.toContain(syntheticStripePdfToken);
  });
});
