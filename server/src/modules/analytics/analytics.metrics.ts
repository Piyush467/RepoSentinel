import type {
  AnalyticsInterval,
  HealthBand,
  HealthFactorBreakdownItem,
  RepositoryHealthScore,
} from "@reposentinel/shared";
import type {
  CodeIntelligenceStatus,
  IndexingRunStatus,
  IngestionStatus,
  SecurityScanStatus,
} from "@reposentinel/shared";

export const HEALTH_SCORE_DISCLAIMER =
  "Estimated composite indicator derived deterministically from persisted static analysis, AST/dependency, quality metrics, and AI review signals; not an objective guarantee of software quality or production safety.";

export const HEALTH_SCORE_FORMULA_DESCRIPTION =
  "Weighted average over available domains: Security Posture (35%), Code Quality & Maintainability (25%), Architecture & Dependency Hygiene (20%), and Latest AI Review Posture (20%). Returns 'Not enough data' unless ingestion and at least one analysis pipeline have completed.";

export interface RepositoryHealthInput {
  repositoryId: string;
  repositoryName: string;
  fullName: string;
  ingestionStatus: IngestionStatus;
  codeIntelligenceStatus: CodeIntelligenceStatus | null;
  securityScanStatus: SecurityScanStatus | null;
  ragIndexStatus: IndexingRunStatus | null;
  updatedAt: Date;
  hasCompletedCodeReview: boolean;
  hasCompletedSecurityScan: boolean;
  openSecurityBySeverity: {
    CRITICAL: number;
    HIGH: number;
    MEDIUM: number;
    LOW: number;
  };
  qualitySummary: {
    measuredFiles: number;
    avgMaintainabilityIndex: number | null;
    highComplexityFiles: number;
    totalDuplicateBlocks: number;
  };
  codeIntelSummary: {
    hasAnalysis: boolean;
    totalDependencies: number;
    unresolvedDependencies: number;
    cycleCount: number;
  };
  openReviewBySeverity: {
    CRITICAL: number;
    HIGH: number;
    MEDIUM: number;
    LOW: number;
  };
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function computeRepositoryHealthScore(input: RepositoryHealthInput): RepositoryHealthScore {
  const missingSignals: string[] = [];
  if (!input.codeIntelSummary.hasAnalysis) missingSignals.push("Code Intelligence (AST & Graph)");
  if (!input.hasCompletedSecurityScan) missingSignals.push("Security & Secrets Scan");
  if (input.qualitySummary.measuredFiles === 0) missingSignals.push("File Quality Metrics");
  if (input.ragIndexStatus !== "COMPLETED") missingSignals.push("RAG Vector Index");
  if (!input.hasCompletedCodeReview) missingSignals.push("AI Code Review");

  const completedStages =
    (input.ingestionStatus === "COMPLETED" ? 1 : 0) +
    (input.codeIntelSummary.hasAnalysis ? 1 : 0) +
    (input.hasCompletedSecurityScan ? 1 : 0) +
    (input.ragIndexStatus === "COMPLETED" ? 1 : 0) +
    (input.hasCompletedCodeReview ? 1 : 0);
  const analysisCoveragePercent = Math.round((completedStages / 5) * 100);

  const openSecurityCount =
    input.openSecurityBySeverity.CRITICAL +
    input.openSecurityBySeverity.HIGH +
    input.openSecurityBySeverity.MEDIUM +
    input.openSecurityBySeverity.LOW;
  const criticalHighSecurityCount =
    input.openSecurityBySeverity.CRITICAL + input.openSecurityBySeverity.HIGH;
  const openReviewCount =
    input.openReviewBySeverity.CRITICAL +
    input.openReviewBySeverity.HIGH +
    input.openReviewBySeverity.MEDIUM +
    input.openReviewBySeverity.LOW;

  const factors: HealthFactorBreakdownItem[] = [];

  // 1. Security Posture (Weight 35)
  if (input.hasCompletedSecurityScan) {
    const critDed = Math.min(54, input.openSecurityBySeverity.CRITICAL * 18);
    const highDed = Math.min(36, input.openSecurityBySeverity.HIGH * 9);
    const medDed = Math.min(18, input.openSecurityBySeverity.MEDIUM * 3);
    const lowDed = Math.min(8, input.openSecurityBySeverity.LOW * 1);
    const score = clampScore(100 - critDed - highDed - medDed - lowDed);
    const deductions: string[] = [];
    if (critDed > 0)
      deductions.push(`-${critDed} pts (${input.openSecurityBySeverity.CRITICAL} open CRITICAL)`);
    if (highDed > 0)
      deductions.push(`-${highDed} pts (${input.openSecurityBySeverity.HIGH} open HIGH)`);
    if (medDed > 0)
      deductions.push(`-${medDed} pts (${input.openSecurityBySeverity.MEDIUM} open MEDIUM)`);
    if (lowDed > 0)
      deductions.push(`-${lowDed} pts (${input.openSecurityBySeverity.LOW} open LOW)`);

    factors.push({
      factor: "Security Posture",
      key: "SECURITY",
      available: true,
      weight: 35,
      score,
      summary:
        openSecurityCount === 0
          ? "Zero open security/secret/vulnerability findings."
          : `${openSecurityCount} active finding(s) across open/confirmed states.`,
      deductions,
    });
  } else {
    factors.push({
      factor: "Security Posture",
      key: "SECURITY",
      available: false,
      weight: 35,
      score: null,
      summary: "Security scan has not completed yet.",
      deductions: [],
    });
  }

  // 2. Code Quality & Maintainability (Weight 25)
  if (input.qualitySummary.measuredFiles > 0) {
    const baseMi =
      input.qualitySummary.avgMaintainabilityIndex !== null
        ? input.qualitySummary.avgMaintainabilityIndex
        : 85;
    const complexityDed = Math.min(25, input.qualitySummary.highComplexityFiles * 4);
    const dupDed = Math.min(20, input.qualitySummary.totalDuplicateBlocks * 2);
    const score = clampScore(baseMi - complexityDed - dupDed);
    const deductions: string[] = [];
    if (input.qualitySummary.avgMaintainabilityIndex !== null) {
      deductions.push(
        `Base maintainability index avg: ${input.qualitySummary.avgMaintainabilityIndex.toFixed(1)}`,
      );
    }
    if (complexityDed > 0) {
      deductions.push(
        `-${complexityDed} pts (${input.qualitySummary.highComplexityFiles} high-complexity file(s) >= 15 cyclomatic)`,
      );
    }
    if (dupDed > 0) {
      deductions.push(
        `-${dupDed} pts (${input.qualitySummary.totalDuplicateBlocks} duplicate block(s))`,
      );
    }
    factors.push({
      factor: "Code Quality & Maintainability",
      key: "CODE_QUALITY",
      available: true,
      weight: 25,
      score,
      summary: `Measured across ${input.qualitySummary.measuredFiles} analyzable file(s).`,
      deductions,
    });
  } else {
    factors.push({
      factor: "Code Quality & Maintainability",
      key: "CODE_QUALITY",
      available: false,
      weight: 25,
      score: null,
      summary: "No file quality metrics persisted yet.",
      deductions: [],
    });
  }

  // 3. Architecture & Dependency Hygiene (Weight 20)
  if (input.codeIntelSummary.hasAnalysis) {
    const cycleDed = Math.min(32, input.codeIntelSummary.cycleCount * 8);
    const unresolvedRatio =
      input.codeIntelSummary.totalDependencies > 0
        ? input.codeIntelSummary.unresolvedDependencies / input.codeIntelSummary.totalDependencies
        : 0;
    const unresolvedDed = Math.min(25, Math.round(unresolvedRatio * 50));
    const score = clampScore(100 - cycleDed - unresolvedDed);
    const deductions: string[] = [];
    if (cycleDed > 0) {
      deductions.push(
        `-${cycleDed} pts (${input.codeIntelSummary.cycleCount} circular dependency SCCs)`,
      );
    }
    if (unresolvedDed > 0) {
      deductions.push(
        `-${unresolvedDed} pts (${input.codeIntelSummary.unresolvedDependencies}/${input.codeIntelSummary.totalDependencies} unresolved imports)`,
      );
    }
    factors.push({
      factor: "Architecture & Dependency Hygiene",
      key: "ARCHITECTURE",
      available: true,
      weight: 20,
      score,
      summary: `${input.codeIntelSummary.cycleCount} cycle(s), ${input.codeIntelSummary.unresolvedDependencies} unresolved import(s).`,
      deductions,
    });
  } else {
    factors.push({
      factor: "Architecture & Dependency Hygiene",
      key: "ARCHITECTURE",
      available: false,
      weight: 20,
      score: null,
      summary: "Code intelligence analysis has not completed yet.",
      deductions: [],
    });
  }

  // 4. Latest AI Code Review Posture (Weight 20)
  if (input.hasCompletedCodeReview) {
    const critDed = Math.min(45, input.openReviewBySeverity.CRITICAL * 15);
    const highDed = Math.min(32, input.openReviewBySeverity.HIGH * 8);
    const medDed = Math.min(18, input.openReviewBySeverity.MEDIUM * 3);
    const lowDed = Math.min(6, input.openReviewBySeverity.LOW * 1);
    const score = clampScore(100 - critDed - highDed - medDed - lowDed);
    const deductions: string[] = [];
    if (critDed > 0)
      deductions.push(
        `-${critDed} pts (${input.openReviewBySeverity.CRITICAL} open CRITICAL review finding)`,
      );
    if (highDed > 0)
      deductions.push(
        `-${highDed} pts (${input.openReviewBySeverity.HIGH} open HIGH review finding)`,
      );
    if (medDed > 0)
      deductions.push(
        `-${medDed} pts (${input.openReviewBySeverity.MEDIUM} open MEDIUM review finding)`,
      );
    if (lowDed > 0)
      deductions.push(`-${lowDed} pts (${input.openReviewBySeverity.LOW} open LOW review finding)`);

    factors.push({
      factor: "Latest AI Code Review Posture",
      key: "AI_REVIEW",
      available: true,
      weight: 20,
      score,
      summary: `${openReviewCount} open finding(s) in latest completed review.`,
      deductions,
    });
  } else {
    factors.push({
      factor: "Latest AI Code Review Posture",
      key: "AI_REVIEW",
      available: false,
      weight: 20,
      score: null,
      summary: "No completed AI code review yet.",
      deductions: [],
    });
  }

  const availableFactors = factors.filter((f) => f.available && f.score !== null);
  if (input.ingestionStatus !== "COMPLETED" || availableFactors.length === 0) {
    return {
      repositoryId: input.repositoryId,
      repositoryName: input.repositoryName,
      fullName: input.fullName,
      status: "INSUFFICIENT_DATA",
      band: "INSUFFICIENT_DATA",
      label: "Not enough data",
      score: null,
      analysisCoveragePercent,
      missingSignals,
      disclaimer: HEALTH_SCORE_DISCLAIMER,
      formulaDescription: HEALTH_SCORE_FORMULA_DESCRIPTION,
      factors,
      counts: {
        openSecurityFindings: openSecurityCount,
        criticalHighSecurityFindings: criticalHighSecurityCount,
        openReviewFindings: openReviewCount,
        dependencyCycles: input.codeIntelSummary.cycleCount,
        highComplexityFiles: input.qualitySummary.highComplexityFiles,
      },
      updatedAt: input.updatedAt.toISOString(),
    };
  }

  const weightedSum = availableFactors.reduce((acc, f) => acc + f.score! * f.weight, 0);
  const totalWeight = availableFactors.reduce((acc, f) => acc + f.weight, 0);
  const score = clampScore(weightedSum / totalWeight);
  const band: HealthBand = score >= 80 ? "HEALTHY" : score >= 60 ? "MODERATE" : "ATTENTION";
  const label =
    band === "HEALTHY" ? "Healthy" : band === "MODERATE" ? "Moderate Risk" : "Needs Attention";

  return {
    repositoryId: input.repositoryId,
    repositoryName: input.repositoryName,
    fullName: input.fullName,
    status: "SCORED",
    band,
    label,
    score,
    analysisCoveragePercent,
    missingSignals,
    disclaimer: HEALTH_SCORE_DISCLAIMER,
    formulaDescription: HEALTH_SCORE_FORMULA_DESCRIPTION,
    factors,
    counts: {
      openSecurityFindings: openSecurityCount,
      criticalHighSecurityFindings: criticalHighSecurityCount,
      openReviewFindings: openReviewCount,
      dependencyCycles: input.codeIntelSummary.cycleCount,
      highComplexityFiles: input.qualitySummary.highComplexityFiles,
    },
    updatedAt: input.updatedAt.toISOString(),
  };
}

export function formatPeriodBucket(date: Date, interval: AnalyticsInterval): string {
  const utcYear = date.getUTCFullYear();
  const utcMonth = date.getUTCMonth();
  const utcDate = date.getUTCDate();

  if (interval === "month") {
    return `${utcYear}-${String(utcMonth + 1).padStart(2, "0")}-01`;
  }

  if (interval === "week") {
    const d = new Date(Date.UTC(utcYear, utcMonth, utcDate));
    const day = d.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().slice(0, 10);
  }

  return `${utcYear}-${String(utcMonth + 1).padStart(2, "0")}-${String(utcDate).padStart(2, "0")}`;
}
