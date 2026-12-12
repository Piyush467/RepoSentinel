import type {
  FindingCategory,
  FindingConfidence,
  FindingSeverity,
  FindingTool,
  QualityRollupMetrics,
  ScannerStageStatus,
} from "@reposentinel/shared";

export interface NormalizedFindingDraft {
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  description: string;
  ruleId: string;
  relativePath: string;
  startLine: number;
  startColumn?: number | null;
  endLine?: number | null;
  endColumn?: number | null;
  maskedEvidence: string | null;
  fingerprint: string;
  confidence: FindingConfidence;
  tool: FindingTool;
  remediation: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ScannerExecutionResult {
  status: Exclude<ScannerStageStatus, "PENDING">;
  findings: NormalizedFindingDraft[];
  errorMessage?: string;
}

export interface NormalizedPackageDependency {
  ecosystem: "npm" | "PyPI" | "crates.io" | "Go";
  name: string;
  version: string;
  manifestPath: string;
  startLine: number;
}

export interface FileQualityComputed {
  fileId: string;
  relativePath: string;
  language: string;
  lineCount: number;
  functionCount: number;
  maxCyclomaticComplexity: number;
  avgCyclomaticComplexity: number;
  maxFunctionLength: number;
  maxNestingDepth: number;
  maxParameterCount: number;
  maintainabilityIndex: number | null;
  duplicateBlockCount: number;
  details: Record<string, unknown>;
}

export interface QualityAnalysisExecutionResult extends ScannerExecutionResult {
  rollup: QualityRollupMetrics | null;
  fileMetrics: FileQualityComputed[];
}
