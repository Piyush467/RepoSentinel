import type { QuestionCategory } from "@reposentinel/shared";
import type { AssistantClassificationResult } from "../types.js";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "between",
  "by",
  "can",
  "code",
  "could",
  "do",
  "does",
  "explain",
  "file",
  "files",
  "for",
  "from",
  "function",
  "how",
  "in",
  "is",
  "it",
  "its",
  "me",
  "module",
  "modules",
  "of",
  "on",
  "or",
  "please",
  "repo",
  "repository",
  "show",
  "tell",
  "that",
  "the",
  "this",
  "to",
  "two",
  "used",
  "uses",
  "using",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
  "work",
  "works",
]);

export function extractFilePathsFromQuestion(question: string): string[] {
  const matches =
    question.match(
      /(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+|\b[A-Za-z0-9_.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|json|yml|yaml|md|prisma)\b/gi,
    ) ?? [];
  return [...new Set(matches.map((m) => m.replace(/^["'`]|["'`]$/g, "")))].slice(0, 6);
}

export function extractSymbolCandidatesFromQuestion(question: string): string[] {
  const backtickMatches = [...question.matchAll(/`([A-Za-z_][A-Za-z0-9_.]*)`/g)]
    .map((m) => m[1] ?? "")
    .filter((s) => s.length >= 2 && !s.includes("/"));

  const camelOrSnakeMatches =
    question.match(
      /\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[a-z]+_[a-z0-9_]+)\b/g,
    ) ?? [];

  const combined = new Set<string>([
    ...backtickMatches,
    ...camelOrSnakeMatches.filter((s) => !["RepoSentinel"].includes(s)),
  ]);

  return [...combined].slice(0, 8);
}

export function extractMeaningfulKeywords(question: string): string[] {
  const tokens = question
    .split(/[^A-Za-z0-9_.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const keywords = new Set<string>();
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (!STOP_WORDS.has(lower)) {
      keywords.add(lower);
    }
    const splitParts = token
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[_\s./-]+/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length >= 2 && !STOP_WORDS.has(p));

    for (const part of splitParts) {
      keywords.add(part);
    }
  }

  return [...keywords].slice(0, 14);
}

export function classifyQuestionText(question: string): AssistantClassificationResult {
  const trimmed = question.trim();
  const lower = trimmed.toLowerCase();
  const extractedPaths = extractFilePathsFromQuestion(trimmed);
  const extractedSymbols = extractSymbolCandidatesFromQuestion(trimmed);
  const queryKeywords = extractMeaningfulKeywords(trimmed);

  let lowerForTopic = lower;
  for (const p of extractedPaths) {
    lowerForTopic = lowerForTopic.replaceAll(p.toLowerCase(), " ");
  }

  let category: QuestionCategory = "UNKNOWN";

  if (trimmed.length < 3 || /^(hi|hello|hey|help|test|\?+)$/i.test(trimmed)) {
    category = "UNKNOWN";
  } else if (
    /\b(compare|comparison|difference|versus|vs\.?|relationship between|interact|between .* and )\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "COMPARISON";
  } else if (
    /\b(depend|dependency|dependencies|import|imports|imported|export|exports|cycle|circular|graph|calls|calling)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "DEPENDENCY_ANALYSIS";
  } else if (
    /\b(security|vulnerability|vulnerabilities|secret|secrets|cve|semgrep|osv|injection|xss|ssrf|zip slip|sanitize|sanitization|finding|findings)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "SECURITY_ANALYSIS";
  } else if (
    /\b(auth|authentication|authorize|authorization|login|logout|jwt|token|refresh token|session|cookie|password|rbac)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "AUTHENTICATION_FLOW";
  } else if (
    extractedPaths.length > 0 &&
    /\b(file|what is in|explain|purpose of|does .* do|contents)\b/i.test(lowerForTopic) &&
    !/\b(flow|pipeline|architecture)\b/i.test(lowerForTopic)
  ) {
    category = "FILE_EXPLANATION";
  } else if (
    /\b(architecture|structure|high-level|high level|layers|components|how is .* organized|stack)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "ARCHITECTURE";
  } else if (
    /\b(flow|pipeline|lifecycle|end-to-end|sequence|step by step|how does .* work|request flow|data flow)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "CODE_FLOW";
  } else if (
    extractedSymbols.length > 0 &&
    /\b(function|method|class|explain|what does|how does)\b/i.test(lowerForTopic)
  ) {
    category = "FUNCTION_EXPLANATION";
  } else if (
    extractedSymbols.length > 0 ||
    /\b(where is|defined|definition|declared|symbol|locate|find)\b/i.test(lowerForTopic)
  ) {
    category = "SYMBOL_LOOKUP";
  } else if (
    /\b(overview|repository|repo|project|app|application|purpose|what does this|summarize|summary)\b/i.test(
      lowerForTopic,
    )
  ) {
    category = "GENERAL_REPOSITORY";
  } else if (queryKeywords.length > 0) {
    category = "CODE_FLOW";
  }

  return {
    category,
    extractedPaths,
    extractedSymbols,
    queryKeywords,
  };
}
