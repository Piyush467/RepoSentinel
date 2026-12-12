import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  DuplicateCodeCandidate,
  QualityRollupMetrics,
  QualityThresholds,
} from "@reposentinel/shared";
import type Parser from "web-tree-sitter";
import { env } from "../../config/env.js";
import {
  createConfiguredParser,
  resolveParserLanguage,
} from "../code-intelligence/parser/tree-sitter-loader.js";
import type { SupportedParserLanguage } from "../code-intelligence/types.js";
import { assertStrictChildWithinBase } from "../repository-ingestion/storage.service.js";
import type {
  FileQualityComputed,
  NormalizedFindingDraft,
  QualityAnalysisExecutionResult,
} from "./types.js";

export const QUALITY_THRESHOLDS: QualityThresholds = {
  maxCyclomaticComplexity: 10,
  maxFunctionLength: 60,
  maxNestingDepth: 4,
  maxParameterCount: 5,
  maxFileLines: 400,
  duplicateMinTokens: 25,
};

export interface FunctionQualitySample {
  name: string;
  startLine: number;
  endLine: number;
  lineCount: number;
  cyclomaticComplexity: number;
  nestingDepth: number;
  parameterCount: number;
}

export interface QualityFileInput {
  id: string;
  relativePath: string;
  extension: string;
  language: string;
  lineCount: number | null;
}

const JS_TS_FUNCTION_NODE_TYPES = new Set([
  "function_declaration",
  "generator_function_declaration",
  "function_expression",
  "arrow_function",
  "method_definition",
]);

const PYTHON_FUNCTION_NODE_TYPES = new Set(["function_definition"]);

const NESTING_NODE_TYPES = new Set([
  "if_statement",
  "elif_clause",
  "for_statement",
  "for_in_statement",
  "while_statement",
  "do_statement",
  "switch_statement",
  "try_statement",
  "catch_clause",
  "except_clause",
  "with_statement",
]);

const BRANCH_DECISION_NODE_TYPES = new Set([
  "if_statement",
  "elif_clause",
  "for_statement",
  "for_in_statement",
  "while_statement",
  "do_statement",
  "switch_case",
  "catch_clause",
  "except_clause",
  "conditional_expression",
  "ternary_expression",
]);

function extractFunctionName(node: Parser.SyntaxNode): string {
  const nameNode = node.childForFieldName("name");
  if (nameNode) return nameNode.text;

  if (node.parent?.type === "variable_declarator") {
    const varName = node.parent.childForFieldName("name");
    if (varName) return varName.text;
  }

  return "anonymous";
}

function countFunctionParameters(
  node: Parser.SyntaxNode,
  parserLanguage: SupportedParserLanguage,
): number {
  const paramsNode = node.childForFieldName("parameters");
  if (!paramsNode) {
    // Single-argument arrow function without parentheses: `x => x + 1`
    return node.type === "arrow_function" && node.childForFieldName("parameter") ? 1 : 0;
  }

  let count = 0;
  for (const child of paramsNode.namedChildren) {
    if (child.type === "comment" || child.type === "ERROR") continue;
    const text = child.text.trim();
    if (parserLanguage === "python" && (text === "self" || text === "cls")) continue;
    if (parserLanguage !== "python" && text.startsWith("this")) continue;
    count += 1;
  }
  return count;
}

function analyzeFunctionBodyComplexity(
  rootBodyNode: Parser.SyntaxNode,
  isPython: boolean,
): { cyclomaticComplexity: number; nestingDepth: number } {
  let decisionPoints = 0;
  let maxDepth = 0;

  function walk(node: Parser.SyntaxNode, depth: number): void {
    // Nested function declarations count independently under their own function metric
    if (
      node.id !== rootBodyNode.id &&
      (isPython
        ? PYTHON_FUNCTION_NODE_TYPES.has(node.type)
        : JS_TS_FUNCTION_NODE_TYPES.has(node.type))
    ) {
      return;
    }

    let nextDepth = depth;
    if (NESTING_NODE_TYPES.has(node.type)) {
      nextDepth = depth + 1;
      if (nextDepth > maxDepth) {
        maxDepth = nextDepth;
      }
    }

    if (BRANCH_DECISION_NODE_TYPES.has(node.type)) {
      decisionPoints += 1;
    } else if (node.type === "binary_expression" || node.type === "boolean_operator") {
      const opNode = node.childForFieldName("operator");
      const op = opNode?.text ?? "";
      if (op === "&&" || op === "||" || op === "??" || op === "and" || op === "or") {
        decisionPoints += 1;
      }
    }

    for (const child of node.namedChildren) {
      walk(child, nextDepth);
    }
  }

  walk(rootBodyNode, 0);

  return {
    cyclomaticComplexity: 1 + decisionPoints,
    nestingDepth: maxDepth,
  };
}

export function extractAstQualityFromTree(
  rootNode: Parser.SyntaxNode,
  parserLanguage: SupportedParserLanguage,
): FunctionQualitySample[] {
  const isPython = parserLanguage === "python";
  const samples: FunctionQualitySample[] = [];

  function walk(node: Parser.SyntaxNode): void {
    const isFunction = isPython
      ? PYTHON_FUNCTION_NODE_TYPES.has(node.type)
      : JS_TS_FUNCTION_NODE_TYPES.has(node.type);

    if (isFunction) {
      const startLine = node.startPosition.row + 1;
      const endLine = Math.max(startLine, node.endPosition.row + 1);
      const lineCount = endLine - startLine + 1;
      const parameterCount = countFunctionParameters(node, parserLanguage);
      const bodyNode = node.childForFieldName("body") ?? node;
      const { cyclomaticComplexity, nestingDepth } = analyzeFunctionBodyComplexity(
        bodyNode,
        isPython,
      );

      samples.push({
        name: extractFunctionName(node),
        startLine,
        endLine,
        lineCount,
        cyclomaticComplexity,
        nestingDepth,
        parameterCount,
      });
    }

    for (const child of node.namedChildren) {
      walk(child);
    }
  }

  walk(rootNode);
  return samples;
}

/**
 * Deterministic bounded Maintainability Indicator (0..100).
 * Computed strictly from AST-extracted cyclomatic complexity, nesting depth, max function length, and file line count.
 * Formula: clamp(100 - 3.5 * max(0, avgCC - 1) - 0.15 * maxFnLen - 4.0 * maxDepth - 0.03 * fileLines, 0, 100)
 */
export function computeMaintainabilityIndicator(params: {
  avgCyclomaticComplexity: number;
  maxFunctionLength: number;
  maxNestingDepth: number;
  fileLineCount: number;
}): number {
  const raw =
    100 -
    3.5 * Math.max(0, params.avgCyclomaticComplexity - 1) -
    0.15 * params.maxFunctionLength -
    4.0 * params.maxNestingDepth -
    0.03 * params.fileLineCount;

  return Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
}

interface NormalizedToken {
  token: string;
  line: number;
}

const CODE_KEYWORDS = new Set([
  "function",
  "const",
  "let",
  "var",
  "return",
  "if",
  "else",
  "elif",
  "for",
  "while",
  "switch",
  "case",
  "break",
  "continue",
  "try",
  "catch",
  "finally",
  "throw",
  "raise",
  "async",
  "await",
  "class",
  "def",
  "import",
  "export",
  "from",
  "new",
  "true",
  "false",
  "null",
  "none",
]);

function stripCommentsForTokenization(source: string): string[] {
  // Replace comments line-by-line preserving exact line count
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => "\n".repeat(block.split("\n").length - 1))
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\/\/.*$/, "").replace(/#.*$/, ""));
}

export function tokenizeNormalizedSource(source: string): NormalizedToken[] {
  const lines = stripCommentsForTokenization(source);
  const tokens: NormalizedToken[] = [];
  const tokenRegex =
    /"[^"\n]*"|'[^'\n]*'|`[^`\n]*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|[{}()[\].,:;+-/*=<>!&|?]+/g;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i]!;
    const trimmed = lineText.trim();
    // Skip pure import lines so shared headers don't trigger clone detection
    if (trimmed.startsWith("import ") || trimmed.startsWith("from ")) {
      continue;
    }

    tokenRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = tokenRegex.exec(lineText)) !== null) {
      const raw = m[0];
      let normalized = raw;
      if (raw.startsWith('"') || raw.startsWith("'") || raw.startsWith("`")) {
        normalized = "$STR";
      } else if (/^\d/.test(raw)) {
        normalized = "$NUM";
      } else if (/^[A-Za-z_]/.test(raw) && !CODE_KEYWORDS.has(raw.toLowerCase())) {
        normalized = "$ID";
      }
      tokens.push({ token: normalized, line: i + 1 });
    }
  }

  return tokens;
}

export function detectDuplicateCodeCandidates(
  sources: Array<{ relativePath: string; content: string }>,
  minTokens = QUALITY_THRESHOLDS.duplicateMinTokens,
): DuplicateCodeCandidate[] {
  const windowMap = new Map<
    string,
    { relativePath: string; startLine: number; endLine: number }[]
  >();

  for (const file of sources) {
    const tokens = tokenizeNormalizedSource(file.content);
    if (tokens.length < minTokens) continue;

    for (let i = 0; i <= tokens.length - minTokens; i++) {
      const slice = tokens.slice(i, i + minTokens);
      const startLine = slice[0]!.line;
      const endLine = slice[slice.length - 1]!.line;
      if (endLine - startLine + 1 < 5) continue;

      const joined = slice.map((t) => t.token).join(" ");
      // Skip degenerate repetitive tokens (e.g. long object keys lists of identical `$ID : $STR ,`)
      const distinct = new Set(slice.map((t) => t.token));
      if (distinct.size < 5) continue;

      const hash = crypto.createHash("sha256").update(joined).digest("hex").slice(0, 24);
      const existing = windowMap.get(hash) ?? [];
      existing.push({
        relativePath: file.relativePath,
        startLine,
        endLine,
      });
      windowMap.set(hash, existing);
    }
  }

  const candidates: DuplicateCodeCandidate[] = [];
  const coveredPairs = new Set<string>();

  for (const [hash, occurrences] of windowMap.entries()) {
    if (occurrences.length < 2) continue;

    const first = occurrences[0]!;
    for (let j = 1; j < occurrences.length; j++) {
      const second = occurrences[j]!;
      const sameFileOverlap =
        first.relativePath === second.relativePath && second.startLine <= first.endLine + 2;
      if (sameFileOverlap) continue;

      // Collapse adjacent shifted windows for the same file pair region
      const regionKey = `${first.relativePath}:${Math.floor(first.startLine / 8)}|${second.relativePath}:${Math.floor(second.startLine / 8)}`;
      if (coveredPairs.has(regionKey)) continue;
      coveredPairs.add(regionKey);

      candidates.push({
        fingerprint: hash,
        tokenCount: minTokens,
        lineCount: Math.max(1, first.endLine - first.startLine + 1),
        fileA: first.relativePath,
        startLineA: first.startLine,
        endLineA: first.endLine,
        fileB: second.relativePath,
        startLineB: second.startLine,
        endLineB: second.endLine,
      });

      if (candidates.length >= 25) {
        return candidates;
      }
    }
  }

  return candidates;
}

function buildQualityFingerprint(
  ruleId: string,
  relativePath: string,
  startLine: number,
  extra: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`QUALITY|${ruleId}|${relativePath}|${startLine}|${extra}`)
    .digest("hex")
    .slice(0, 40);
}

export function analyzeSourceCodeQualitySync(params: {
  file: QualityFileInput;
  rootNode: Parser.SyntaxNode | null;
  parserLanguage: SupportedParserLanguage | null;
  actualLineCount: number;
}): {
  metric: FileQualityComputed;
  findings: NormalizedFindingDraft[];
} {
  const { file, rootNode, parserLanguage, actualLineCount } = params;
  const functions =
    rootNode && parserLanguage ? extractAstQualityFromTree(rootNode, parserLanguage) : [];

  const findings: NormalizedFindingDraft[] = [];

  if (actualLineCount > QUALITY_THRESHOLDS.maxFileLines) {
    findings.push({
      category: "CODE_QUALITY",
      severity: actualLineCount > QUALITY_THRESHOLDS.maxFileLines * 2 ? "MEDIUM" : "LOW",
      title: `Large source file (${actualLineCount} lines)`,
      description: `${file.relativePath} contains ${actualLineCount} lines, exceeding the ${QUALITY_THRESHOLDS.maxFileLines}-line threshold.`,
      ruleId: "quality.large-file",
      relativePath: file.relativePath,
      startLine: 1,
      endLine: actualLineCount,
      maskedEvidence: `lineCount=${actualLineCount} (threshold=${QUALITY_THRESHOLDS.maxFileLines})`,
      fingerprint: buildQualityFingerprint("quality.large-file", file.relativePath, 1, "file"),
      confidence: "HIGH",
      tool: "CODE_QUALITY",
      remediation: "Split cohesive responsibilities into smaller focused modules.",
      metadata: { lineCount: actualLineCount, threshold: QUALITY_THRESHOLDS.maxFileLines },
    });
  }

  let maxCC = 0;
  let sumCC = 0;
  let maxFnLen = 0;
  let maxDepth = 0;
  let maxParams = 0;

  for (const fn of functions) {
    if (fn.cyclomaticComplexity > maxCC) maxCC = fn.cyclomaticComplexity;
    sumCC += fn.cyclomaticComplexity;
    if (fn.lineCount > maxFnLen) maxFnLen = fn.lineCount;
    if (fn.nestingDepth > maxDepth) maxDepth = fn.nestingDepth;
    if (fn.parameterCount > maxParams) maxParams = fn.parameterCount;

    if (fn.cyclomaticComplexity > QUALITY_THRESHOLDS.maxCyclomaticComplexity) {
      findings.push({
        category: "CODE_QUALITY",
        severity: fn.cyclomaticComplexity >= 20 ? "HIGH" : "MEDIUM",
        title: `High cyclomatic complexity in ${fn.name} (CC=${fn.cyclomaticComplexity})`,
        description: `Function '${fn.name}' has cyclomatic complexity ${fn.cyclomaticComplexity} (threshold ${QUALITY_THRESHOLDS.maxCyclomaticComplexity}).`,
        ruleId: "quality.high-cyclomatic-complexity",
        relativePath: file.relativePath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        maskedEvidence: `fn=${fn.name}, cyclomaticComplexity=${fn.cyclomaticComplexity}`,
        fingerprint: buildQualityFingerprint(
          "quality.high-cyclomatic-complexity",
          file.relativePath,
          fn.startLine,
          fn.name,
        ),
        confidence: "HIGH",
        tool: "CODE_QUALITY",
        remediation:
          "Extract independent branches into smaller helper functions and prefer early returns.",
        metadata: {
          functionName: fn.name,
          cyclomaticComplexity: fn.cyclomaticComplexity,
          threshold: QUALITY_THRESHOLDS.maxCyclomaticComplexity,
        },
      });
    }

    if (fn.lineCount > QUALITY_THRESHOLDS.maxFunctionLength) {
      findings.push({
        category: "CODE_QUALITY",
        severity: fn.lineCount > 120 ? "MEDIUM" : "LOW",
        title: `Large function '${fn.name}' (${fn.lineCount} lines)`,
        description: `Function '${fn.name}' spans ${fn.lineCount} lines (threshold ${QUALITY_THRESHOLDS.maxFunctionLength}).`,
        ruleId: "quality.large-function",
        relativePath: file.relativePath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        maskedEvidence: `fn=${fn.name}, lines=${fn.lineCount}`,
        fingerprint: buildQualityFingerprint(
          "quality.large-function",
          file.relativePath,
          fn.startLine,
          fn.name,
        ),
        confidence: "HIGH",
        tool: "CODE_QUALITY",
        remediation: "Decompose this function into focused sub-steps.",
        metadata: {
          functionName: fn.name,
          lineCount: fn.lineCount,
          threshold: QUALITY_THRESHOLDS.maxFunctionLength,
        },
      });
    }

    if (fn.nestingDepth > QUALITY_THRESHOLDS.maxNestingDepth) {
      findings.push({
        category: "CODE_QUALITY",
        severity: "MEDIUM",
        title: `Deep control-flow nesting in '${fn.name}' (depth=${fn.nestingDepth})`,
        description: `Function '${fn.name}' reaches nesting depth ${fn.nestingDepth} (threshold ${QUALITY_THRESHOLDS.maxNestingDepth}).`,
        ruleId: "quality.deep-nesting",
        relativePath: file.relativePath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        maskedEvidence: `fn=${fn.name}, maxNestingDepth=${fn.nestingDepth}`,
        fingerprint: buildQualityFingerprint(
          "quality.deep-nesting",
          file.relativePath,
          fn.startLine,
          fn.name,
        ),
        confidence: "HIGH",
        tool: "CODE_QUALITY",
        remediation: "Flatten nested conditionals with guard clauses or helper extraction.",
        metadata: {
          functionName: fn.name,
          nestingDepth: fn.nestingDepth,
          threshold: QUALITY_THRESHOLDS.maxNestingDepth,
        },
      });
    }

    if (fn.parameterCount > QUALITY_THRESHOLDS.maxParameterCount) {
      findings.push({
        category: "CODE_QUALITY",
        severity: "LOW",
        title: `Long parameter list in '${fn.name}' (${fn.parameterCount} params)`,
        description: `Function '${fn.name}' accepts ${fn.parameterCount} parameters (threshold ${QUALITY_THRESHOLDS.maxParameterCount}).`,
        ruleId: "quality.long-parameter-list",
        relativePath: file.relativePath,
        startLine: fn.startLine,
        endLine: fn.endLine,
        maskedEvidence: `fn=${fn.name}, parameterCount=${fn.parameterCount}`,
        fingerprint: buildQualityFingerprint(
          "quality.long-parameter-list",
          file.relativePath,
          fn.startLine,
          fn.name,
        ),
        confidence: "HIGH",
        tool: "CODE_QUALITY",
        remediation: "Group related parameters into a typed options object or struct.",
        metadata: {
          functionName: fn.name,
          parameterCount: fn.parameterCount,
          threshold: QUALITY_THRESHOLDS.maxParameterCount,
        },
      });
    }
  }

  const avgCC = functions.length > 0 ? Math.round((sumCC / functions.length) * 100) / 100 : 0;
  const maintainabilityIndex =
    parserLanguage !== null && functions.length > 0
      ? computeMaintainabilityIndicator({
          avgCyclomaticComplexity: avgCC,
          maxFunctionLength: maxFnLen,
          maxNestingDepth: maxDepth,
          fileLineCount: actualLineCount,
        })
      : null;

  return {
    metric: {
      fileId: file.id,
      relativePath: file.relativePath,
      language: file.language,
      lineCount: actualLineCount,
      functionCount: functions.length,
      maxCyclomaticComplexity: maxCC,
      avgCyclomaticComplexity: avgCC,
      maxFunctionLength: maxFnLen,
      maxNestingDepth: maxDepth,
      maxParameterCount: maxParams,
      maintainabilityIndex,
      duplicateBlockCount: 0,
      details: {
        astSupported: parserLanguage !== null,
        functions: functions.slice(0, 50),
      },
    },
    findings,
  };
}

export async function runCodeQualityAnalysis(params: {
  repositoryRootDir: string;
  files: QualityFileInput[];
  maxFileBytes?: number;
}): Promise<QualityAnalysisExecutionResult> {
  const maxFileBytes = params.maxFileBytes ?? env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
  const fileMetrics: FileQualityComputed[] = [];
  const findings: NormalizedFindingDraft[] = [];
  const sourcesForDuplicateCheck: Array<{ relativePath: string; content: string }> = [];

  const parsersByLanguage = new Map<SupportedParserLanguage, Parser>();

  try {
    let astAnalyzedFileCount = 0;
    let textOnlyFileCount = 0;

    for (const file of params.files) {
      const fullPath = path.join(params.repositoryRootDir, file.relativePath);
      assertStrictChildWithinBase(params.repositoryRootDir, fullPath);

      let stats;
      try {
        stats = await fs.lstat(fullPath);
      } catch {
        continue;
      }

      if (stats.isSymbolicLink() || !stats.isFile() || stats.size > maxFileBytes) {
        continue;
      }

      const buffer = await fs.readFile(fullPath);
      if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) {
        continue;
      }

      let sourceCode: string;
      try {
        sourceCode = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        continue;
      }

      const splitLines = sourceCode.length === 0 ? 0 : sourceCode.split(/\r\n|\r|\n/).length;
      const actualLineCount = file.lineCount ?? splitLines;
      const parserLanguage = resolveParserLanguage(file.extension);

      let tree: Parser.Tree | null = null;
      if (parserLanguage) {
        let parser = parsersByLanguage.get(parserLanguage);
        if (!parser) {
          parser = await createConfiguredParser(parserLanguage);
          parsersByLanguage.set(parserLanguage, parser);
        }
        tree = parser.parse(sourceCode);
        astAnalyzedFileCount += 1;

        if (sourceCode.length <= 200_000) {
          sourcesForDuplicateCheck.push({ relativePath: file.relativePath, content: sourceCode });
        }
      } else {
        textOnlyFileCount += 1;
      }

      try {
        const result = analyzeSourceCodeQualitySync({
          file,
          rootNode: tree?.rootNode ?? null,
          parserLanguage,
          actualLineCount,
        });
        fileMetrics.push(result.metric);
        findings.push(...result.findings);
      } finally {
        tree?.delete();
      }
    }

    const duplicateCandidates = detectDuplicateCodeCandidates(sourcesForDuplicateCheck);
    const duplicateCountsByFile = new Map<string, number>();

    for (const dup of duplicateCandidates) {
      duplicateCountsByFile.set(dup.fileA, (duplicateCountsByFile.get(dup.fileA) ?? 0) + 1);
      duplicateCountsByFile.set(dup.fileB, (duplicateCountsByFile.get(dup.fileB) ?? 0) + 1);

      findings.push({
        category: "CODE_QUALITY",
        severity: "LOW",
        title: `Duplicate normalized code block (${dup.tokenCount} tokens)`,
        description: `Lines ${dup.startLineA}-${dup.endLineA} in ${dup.fileA} share normalized token structure with lines ${dup.startLineB}-${dup.endLineB} in ${dup.fileB}.`,
        ruleId: "quality.duplicate-code",
        relativePath: dup.fileA,
        startLine: dup.startLineA,
        endLine: dup.endLineA,
        maskedEvidence: `Matches ${dup.fileB}:${dup.startLineB}-${dup.endLineB} (${dup.tokenCount} normalized tokens)`,
        fingerprint: buildQualityFingerprint(
          "quality.duplicate-code",
          dup.fileA,
          dup.startLineA,
          `${dup.fileB}:${dup.startLineB}:${dup.fingerprint}`,
        ),
        confidence: "MEDIUM",
        tool: "CODE_QUALITY",
        remediation: "Consider extracting the shared logic into a reusable helper function.",
        metadata: {
          matchedFile: dup.fileB,
          matchedStartLine: dup.startLineB,
          matchedEndLine: dup.endLineB,
          tokenCount: dup.tokenCount,
        },
      });
    }

    for (const metric of fileMetrics) {
      metric.duplicateBlockCount = duplicateCountsByFile.get(metric.relativePath) ?? 0;
    }

    let totalLinesOfCode = 0;
    let totalFunctions = 0;
    let maxCC = 0;
    let sumCC = 0;
    let maxFnLen = 0;
    let maxDepth = 0;
    let maxParams = 0;
    let miSum = 0;
    let miCount = 0;
    let largeFunctionCount = 0;
    let longParameterListCount = 0;

    for (const metric of fileMetrics) {
      totalLinesOfCode += metric.lineCount;
      totalFunctions += metric.functionCount;
      if (metric.maxCyclomaticComplexity > maxCC) maxCC = metric.maxCyclomaticComplexity;
      if (metric.functionCount > 0) sumCC += metric.avgCyclomaticComplexity * metric.functionCount;
      if (metric.maxFunctionLength > maxFnLen) maxFnLen = metric.maxFunctionLength;
      if (metric.maxNestingDepth > maxDepth) maxDepth = metric.maxNestingDepth;
      if (metric.maxParameterCount > maxParams) maxParams = metric.maxParameterCount;
      if (metric.maintainabilityIndex !== null) {
        miSum += metric.maintainabilityIndex;
        miCount += 1;
      }
    }

    for (const finding of findings) {
      if (finding.ruleId === "quality.large-function") largeFunctionCount += 1;
      if (finding.ruleId === "quality.long-parameter-list") longParameterListCount += 1;
    }

    const rollup: QualityRollupMetrics = {
      analyzedFileCount: fileMetrics.length,
      astAnalyzedFileCount,
      textOnlyFileCount,
      totalLinesOfCode,
      totalFunctions,
      maxCyclomaticComplexity: maxCC,
      averageCyclomaticComplexity:
        totalFunctions > 0 ? Math.round((sumCC / totalFunctions) * 100) / 100 : 0,
      maxFunctionLength: maxFnLen,
      maxNestingDepth: maxDepth,
      maxParameterCount: maxParams,
      averageMaintainabilityIndex: miCount > 0 ? Math.round((miSum / miCount) * 10) / 10 : null,
      duplicateCandidateCount: duplicateCandidates.length,
      largeFunctionCount,
      longParameterListCount,
      duplicateCandidates,
      thresholds: QUALITY_THRESHOLDS,
    };

    return {
      status: "COMPLETED",
      findings,
      rollup,
      fileMetrics,
    };
  } catch (error) {
    return {
      status: "FAILED",
      findings: [],
      rollup: null,
      fileMetrics: [],
      errorMessage: `Code quality analysis failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    for (const parser of parsersByLanguage.values()) {
      parser.delete();
    }
  }
}
