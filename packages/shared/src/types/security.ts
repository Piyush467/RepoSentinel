import type { PaginationMeta } from "./repository.js";

export type SecurityScanStatus =
  | "PENDING"
  | "RUNNING_SEMGREP"
  | "SCANNING_SECRETS"
  | "SCANNING_DEPENDENCIES"
  | "COMPUTING_QUALITY"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export type ScannerStageStatus = "PENDING" | "COMPLETED" | "SKIPPED_UNAVAILABLE" | "FAILED";

export type FindingCategory = "SECURITY" | "SECRET" | "DEPENDENCY_VULNERABILITY" | "CODE_QUALITY";

export type FindingSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";

export type FindingConfidence = "HIGH" | "MEDIUM" | "LOW";

export type FindingStatus = "OPEN" | "CONFIRMED" | "FIXED" | "IGNORED";

export type FindingTool = "SEMGREP" | "SECRET_SCANNER" | "OSV" | "CODE_QUALITY";

export interface QualityThresholds {
  maxCyclomaticComplexity: number;
  maxFunctionLength: number;
  maxNestingDepth: number;
  maxParameterCount: number;
  maxFileLines: number;
  duplicateMinTokens: number;
}

export interface DuplicateCodeCandidate {
  fingerprint: string;
  tokenCount: number;
  lineCount: number;
  fileA: string;
  startLineA: number;
  endLineA: number;
  fileB: string;
  startLineB: number;
  endLineB: number;
}

export interface QualityRollupMetrics {
  analyzedFileCount: number;
  astAnalyzedFileCount: number;
  textOnlyFileCount: number;
  totalLinesOfCode: number;
  totalFunctions: number;
  maxCyclomaticComplexity: number;
  averageCyclomaticComplexity: number;
  maxFunctionLength: number;
  maxNestingDepth: number;
  maxParameterCount: number;
  averageMaintainabilityIndex: number | null;
  duplicateCandidateCount: number;
  largeFunctionCount: number;
  longParameterListCount: number;
  duplicateCandidates: DuplicateCodeCandidate[];
  thresholds: QualityThresholds;
}

export interface RepositoryScanSummary {
  id: string;
  repositoryId: string;
  bullJobId: string | null;
  status: SecurityScanStatus;
  progress: number;
  currentStage: string | null;
  semgrepStatus: ScannerStageStatus;
  secretsStatus: ScannerStageStatus;
  osvStatus: ScannerStageStatus;
  qualityStatus: ScannerStageStatus;
  scannerErrors: Record<string, string>;
  totalFindings: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  infoCount: number;
  securityCount: number;
  secretCount: number;
  vulnerabilityCount: number;
  qualityCount: number;
  dependenciesScanned: number;
  qualityMetrics: QualityRollupMetrics | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScanFindingItem {
  id: string;
  repositoryId: string;
  scanId: string;
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  description: string;
  ruleId: string;
  relativePath: string;
  startLine: number;
  startColumn: number | null;
  endLine: number | null;
  endColumn: number | null;
  maskedEvidence: string | null;
  fingerprint: string;
  confidence: FindingConfidence;
  tool: FindingTool;
  remediation: string | null;
  status: FindingStatus;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedScanFindings {
  items: ScanFindingItem[];
  pagination: PaginationMeta;
}

export interface FileQualityMetricItem {
  id: string;
  repositoryId: string;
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
}

export interface SecuritySummaryPayload {
  repositoryId: string;
  hasScan: boolean;
  latestScan: RepositoryScanSummary | null;
  openFindingsTotal: number;
  severityCounts: Record<FindingSeverity, number>;
  categoryCounts: Record<FindingCategory, number>;
  statusCounts: Record<FindingStatus, number>;
}

export interface QualitySummaryPayload {
  repositoryId: string;
  hasScan: boolean;
  latestScan: RepositoryScanSummary | null;
  metrics: QualityRollupMetrics | null;
  hotspotFiles: FileQualityMetricItem[];
}
