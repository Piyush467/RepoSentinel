import type { AiProviderName, QuestionCategory, RetrievalMethod } from "@reposentinel/shared";
import type { AiGenerationService } from "../ai/index.js";
import type { EmbeddingProvider, VectorStorePort } from "../rag/index.js";

export interface AssistantEvidenceItem {
  evidenceId: string;
  chunkId: string | null;
  fileId: string | null;
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName: string | null;
  qualifiedName: string | null;
  language: string;
  chunkType: string;
  retrievalMethod: RetrievalMethod;
  score: number;
  semanticScore?: number | null;
  lexicalScore?: number | null;
  snippet: string;
  contentHash: string | null;
}

export interface AssistantDependencyContext {
  sourcePath: string;
  targetPath: string | null;
  rawSpecifier: string;
  dependencyType: string;
  resolutionStatus: string;
  startLine: number;
}

export interface AssistantSecurityContext {
  category: string;
  severity: string;
  title: string;
  ruleId: string;
  relativePath: string;
  startLine: number;
  endLine: number | null;
  maskedEvidence: string | null;
}

export interface AssistantRepositoryMetadata {
  repositoryId: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  totalFiles: number;
  eligibleFiles: number;
  ragIndexStatus: string | null;
  indexedChunkCount: number;
  codeIntelligenceStatus: string | null;
  securityScanStatus: string | null;
  sampleFiles: string[];
}

export interface AssistantHistoryTurn {
  role: "USER" | "ASSISTANT";
  content: string;
}

export interface AssistantClassificationResult {
  category: QuestionCategory;
  extractedPaths: string[];
  extractedSymbols: string[];
  queryKeywords: string[];
}

export interface AssistantRetrievalPlan {
  searchQueries: string[];
  targetPaths: string[];
  targetSymbols: string[];
  topKPerQuery: number;
  includeAstSymbols: boolean;
  includeDependencies: boolean;
  includeSecurityFindings: boolean;
  includeRepoOverviewFiles: boolean;
}

export interface AssistantEvidenceEvaluation {
  sufficient: boolean;
  reason: string;
  missingSignals: string[];
}

export interface ValidatedCitationDraft {
  evidenceId: string;
  chunkId: string | null;
  fileId: string | null;
  relativePath: string;
  startLine: number;
  endLine: number;
  symbolName: string | null;
  qualifiedName: string | null;
  language: string | null;
  retrievalMethod: RetrievalMethod;
  score: number;
}

export interface AssistantWorkflowProgressEvent {
  node: string;
  stage: string;
  retrievalAttempt?: number;
  evidenceCount?: number;
}

export interface AssistantWorkflowDeps {
  aiService?: AiGenerationService;
  embeddingProvider?: EmbeddingProvider;
  vectorStore?: VectorStorePort;
  maxRetrievalAttempts?: number;
  maxEvidenceItems?: number;
  maxContextChars?: number;
  onProgress?: (event: AssistantWorkflowProgressEvent) => void;
  abortSignal?: AbortSignal;
}

export interface AssistantWorkflowResult {
  answer: string;
  category: QuestionCategory;
  abstained: boolean;
  confidence: number | null;
  citations: ValidatedCitationDraft[];
  provider: AiProviderName | null;
  model: string | null;
  fallbackUsed: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  durationMs: number;
  retrievalAttempts: number;
  evidenceCount: number;
  citationValidationPassed: boolean;
}
