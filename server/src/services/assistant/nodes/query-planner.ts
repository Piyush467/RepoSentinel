import type { AssistantClassificationResult, AssistantRetrievalPlan } from "../types.js";

export function buildRetrievalPlan(params: {
  question: string;
  classification: AssistantClassificationResult;
  maxEvidenceItems: number;
}): AssistantRetrievalPlan {
  const { question, classification, maxEvidenceItems } = params;
  const searchQueries = new Set<string>([question.trim()]);

  if (classification.extractedSymbols.length > 0) {
    searchQueries.add(classification.extractedSymbols.join(" "));
  }
  if (classification.extractedPaths.length > 0) {
    searchQueries.add(classification.extractedPaths.join(" "));
  }
  if (classification.category === "AUTHENTICATION_FLOW" && searchQueries.size < 3) {
    searchQueries.add("authenticate login jwt token verify generate session");
  } else if (
    classification.category === "COMPARISON" &&
    classification.queryKeywords.length >= 2 &&
    searchQueries.size < 3
  ) {
    // Split keywords into focused searches so both compared modules surface in retrieval
    const first = classification.queryKeywords[0];
    const last = classification.queryKeywords[classification.queryKeywords.length - 1];
    if (first) searchQueries.add(first);
    if (last && last !== first) searchQueries.add(last);
  }

  const category = classification.category;
  const includeDependencies =
    category === "DEPENDENCY_ANALYSIS" ||
    category === "ARCHITECTURE" ||
    category === "COMPARISON" ||
    category === "CODE_FLOW";

  const includeSecurityFindings =
    category === "SECURITY_ANALYSIS" || category === "AUTHENTICATION_FLOW";

  const includeRepoOverviewFiles =
    category === "ARCHITECTURE" || category === "GENERAL_REPOSITORY" || category === "COMPARISON";

  const topKPerQuery = Math.min(12, Math.max(6, Math.ceil(maxEvidenceItems / 2)));

  return {
    searchQueries: [...searchQueries].slice(0, 3),
    targetPaths: classification.extractedPaths,
    targetSymbols: classification.extractedSymbols,
    topKPerQuery,
    includeAstSymbols: true,
    includeDependencies,
    includeSecurityFindings,
    includeRepoOverviewFiles,
  };
}
