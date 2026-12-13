import type { AiProviderName } from "./ai.js";
import type { FileImpactNode } from "./code-intelligence.js";
import type { FindingSeverity } from "./security.js";

export type CodeReviewScope = "REPOSITORY" | "FILE" | "DIRECTORY" | "SYMBOL";

export type CodeReviewStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

export type ReviewFindingCategory =
  | "BUG"
  | "SECURITY"
  | "PERFORMANCE"
  | "ERROR_HANDLING"
  | "MAINTAINABILITY"
  | "DUPLICATION"
  | "ARCHITECTURE"
  | "TYPE_SAFETY";

export type ReviewFindingStatus = "OPEN" | "ACCEPTED" | "DISMISSED" | "RESOLVED";

export type RefactorComplexityRisk = "LOW" | "MEDIUM" | "HIGH";

export type PatchValidationStatus = "VALID" | "SYNTAX_INVALID" | "STALE" | "REJECTED";

export interface ReviewEvidenceReference {
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName?: string | null;
  snippetExcerpt?: string | null;
}

export interface CodeReviewSummary {
  id: string;
  repositoryId: string;
  ownerId: string;
  bullJobId: string | null;
  scope: CodeReviewScope;
  targetFileId: string | null;
  targetPath: string | null;
  targetSymbolId: string | null;
  targetSymbolName: string | null;
  status: CodeReviewStatus;
  progress: number;
  currentStage: string | null;
  summary: string | null;
  filesReviewed: number;
  findingsCount: number;
  recommendationsCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  infoCount: number;
  categoryCounts: Record<string, number>;
  provider: AiProviderName | null;
  model: string | null;
  fallbackUsed: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  durationMs: number | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewFindingItem {
  id: string;
  reviewId: string;
  repositoryId: string;
  fileId: string | null;
  symbolId: string | null;
  category: ReviewFindingCategory;
  severity: FindingSeverity;
  confidence: number;
  title: string;
  explanation: string;
  whyItMatters: string;
  recommendedFix: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName: string | null;
  qualifiedName: string | null;
  evidenceRefs: ReviewEvidenceReference[];
  relatedScanFindingIds: string[];
  patchId: string | null;
  status: ReviewFindingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RefactoringRecommendationItem {
  id: string;
  reviewId: string;
  repositoryId: string;
  fileId: string | null;
  symbolId: string | null;
  title: string;
  problemDescription: string;
  expectedBenefit: string;
  proposedSolution: string;
  affectedFiles: string[];
  affectedSymbols: string[];
  evidenceRefs: ReviewEvidenceReference[];
  estimatedComplexity: RefactorComplexityRisk;
  riskLevel: RefactorComplexityRisk;
  relativePath: string;
  startLine: number;
  endLine: number;
  patchId: string | null;
  createdAt: string;
}

export interface ProposedPatchItem {
  id: string;
  repositoryId: string;
  reviewId: string;
  findingId: string | null;
  recommendationId: string | null;
  fileId: string | null;
  relativePath: string;
  originalContentHash: string;
  originalSnippet: string;
  proposedReplacement: string;
  startLine: number;
  endLine: number;
  unifiedDiff: string;
  explanation: string;
  validationStatus: PatchValidationStatus;
  validationMessage: string;
  syntaxChecked: boolean;
  syntaxValid: boolean | null;
  applied: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CodeReviewDetailPayload {
  review: CodeReviewSummary;
  findings: ReviewFindingItem[];
  recommendations: RefactoringRecommendationItem[];
  patches: ProposedPatchItem[];
}

export interface ImpactRiskBreakdownItem {
  factor: string;
  value: number;
  weight: number;
  points: number;
  description: string;
}

export interface ImpactRiskEstimate {
  score: number;
  level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  disclaimer: string;
  formulaDescription: string;
  breakdown: ImpactRiskBreakdownItem[];
}

export interface RelevantTestFileItem {
  fileId: string;
  relativePath: string;
  language: string;
  matchBasis: "IMPORT_GRAPH" | "FILENAME_CONVENTION";
}

export interface AffectedSecurityFindingItem {
  id: string;
  category: string;
  severity: FindingSeverity;
  title: string;
  relativePath: string;
  startLine: number;
  status: string;
}

export interface ChangeImpactAnalysisPayload {
  repositoryId: string;
  targetFile: {
    fileId: string;
    relativePath: string;
    language: string;
  };
  targetSymbol: {
    id: string;
    name: string;
    qualifiedName: string;
    kind: string;
    startLine: number;
    endLine: number;
  } | null;
  directDependents: FileImpactNode[];
  transitiveDependents: FileImpactNode[];
  directDependencies: FileImpactNode[];
  transitiveDependencies: FileImpactNode[];
  relatedSymbols: Array<{
    id: string;
    name: string;
    qualifiedName: string;
    kind: string;
    relativePath: string;
    startLine: number;
    endLine: number;
  }>;
  cyclesInvolvingTarget: Array<{
    id: string;
    length: number;
    files: Array<{ fileId: string; relativePath: string; language: string }>;
  }>;
  affectedSecurityFindings: AffectedSecurityFindingItem[];
  relevantTestFiles: RelevantTestFileItem[];
  impactRisk: ImpactRiskEstimate;
}
