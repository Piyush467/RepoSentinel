import type { QuestionCategory } from "@reposentinel/shared";
import type {
  AssistantDependencyContext,
  AssistantEvidenceEvaluation,
  AssistantEvidenceItem,
  AssistantRepositoryMetadata,
  AssistantSecurityContext,
} from "../types.js";

export function evaluateRetrievedEvidence(params: {
  question: string;
  category: QuestionCategory;
  queryKeywords: string[];
  extractedPaths: string[];
  extractedSymbols: string[];
  matchedTargetPaths: string[];
  matchedTargetSymbols: string[];
  metadata: AssistantRepositoryMetadata;
  evidence: AssistantEvidenceItem[];
  dependencies: AssistantDependencyContext[];
  securityFindings: AssistantSecurityContext[];
}): AssistantEvidenceEvaluation {
  const {
    category,
    queryKeywords,
    extractedPaths,
    extractedSymbols,
    matchedTargetPaths,
    matchedTargetSymbols,
    metadata,
    evidence,
    dependencies,
    securityFindings,
  } = params;

  if (category === "UNKNOWN" && queryKeywords.length === 0) {
    return {
      sufficient: false,
      reason:
        "The question is too brief or ambiguous to identify which repository files, symbols, or flows to inspect.",
      missingSignals: ["specific_question_terms"],
    };
  }

  if (metadata.eligibleFiles === 0) {
    return {
      sufficient: false,
      reason: "This repository currently has no eligible analyzable source files.",
      missingSignals: ["analyzable_files"],
    };
  }

  if (evidence.length === 0 && securityFindings.length === 0 && dependencies.length === 0) {
    const indexHint =
      metadata.indexedChunkCount === 0
        ? " The RAG vector index has not been built yet or produced zero chunks."
        : "";
    return {
      sufficient: false,
      reason: `No matching repository evidence was found for this question.${indexHint}`,
      missingSignals: ["matching_evidence"],
    };
  }

  // Check explicitly requested file paths
  if (extractedPaths.length > 0) {
    const anyPathFound = extractedPaths.some((reqPath) => {
      const lowerReq = reqPath.toLowerCase();
      return (
        matchedTargetPaths.some((p) => p.toLowerCase().includes(lowerReq)) ||
        evidence.some((e) => e.relativePath.toLowerCase().includes(lowerReq))
      );
    });
    if (!anyPathFound) {
      return {
        sufficient: false,
        reason: `None of the requested file path(s) (${extractedPaths.join(", ")}) were found in the repository.`,
        missingSignals: ["requested_file_missing"],
      };
    }
  }

  // Check explicitly requested symbol names
  if (extractedSymbols.length > 0) {
    const anySymbolFound = extractedSymbols.some((sym) => {
      const lowerSym = sym.toLowerCase();
      return (
        matchedTargetSymbols.some((m) => m.toLowerCase().includes(lowerSym)) ||
        evidence.some(
          (e) =>
            (e.symbolName?.toLowerCase().includes(lowerSym) ?? false) ||
            (e.qualifiedName?.toLowerCase().includes(lowerSym) ?? false) ||
            e.snippet.toLowerCase().includes(lowerSym),
        )
      );
    });
    if (!anySymbolFound) {
      return {
        sufficient: false,
        reason: `The requested symbol(s) (${extractedSymbols.join(", ")}) were not found in retrieved repository code or AST symbols.`,
        missingSignals: ["requested_symbol_missing"],
      };
    }
  }

  // Grounding check against combined retrieved corpus
  const corpusText = [
    ...evidence.map(
      (e) => `${e.relativePath} ${e.symbolName ?? ""} ${e.qualifiedName ?? ""} ${e.snippet}`,
    ),
    ...dependencies.map((d) => `${d.sourcePath} ${d.targetPath ?? ""} ${d.rawSpecifier}`),
    ...securityFindings.map((s) => `${s.title} ${s.ruleId} ${s.relativePath}`),
  ]
    .join("\n")
    .toLowerCase();

  const matchedKeywords = queryKeywords.filter((kw) => corpusText.includes(kw.toLowerCase()));
  const domainMatches =
    (category === "AUTHENTICATION_FLOW" &&
      /\b(auth|jwt|token|login|logout|session|cookie|password|rbac|verify|sign)\b/i.test(
        corpusText,
      )) ||
    (category === "SECURITY_ANALYSIS" &&
      /\b(secret|semgrep|osv|cve|finding|vuln|sanitize|escape|password|token)\b/i.test(
        corpusText,
      )) ||
    (category === "DEPENDENCY_ANALYSIS" && dependencies.length > 0);

  const topSemantic = evidence[0]?.semanticScore ?? 0;

  if (
    category !== "GENERAL_REPOSITORY" &&
    category !== "ARCHITECTURE" &&
    queryKeywords.length > 0 &&
    matchedKeywords.length === 0 &&
    !domainMatches &&
    matchedTargetPaths.length === 0 &&
    matchedTargetSymbols.length === 0 &&
    topSemantic < 0.48
  ) {
    return {
      sufficient: false,
      reason: `Retrieved snippets did not match key terms in the question (${queryKeywords.slice(0, 5).join(", ")}).`,
      missingSignals: ["keyword_grounding_mismatch"],
    };
  }

  // Multi-file check for comparison or dependency questions
  if (category === "COMPARISON") {
    const distinctFiles = new Set(evidence.map((e) => e.relativePath));
    if (distinctFiles.size < 2 && dependencies.length === 0) {
      return {
        sufficient: false,
        reason:
          "Comparison or relationship questions require evidence from at least two distinct modules or dependency edges.",
        missingSignals: ["multi_file_evidence"],
      };
    }
  }

  if (evidence.length === 0) {
    return {
      sufficient: false,
      reason: "No verifiable file/line code chunks were retrieved to support citations.",
      missingSignals: ["code_chunks"],
    };
  }

  return {
    sufficient: true,
    reason: `Retrieved ${evidence.length} verified evidence item(s) across ${new Set(evidence.map((e) => e.relativePath)).size} file(s).`,
    missingSignals: [],
  };
}
