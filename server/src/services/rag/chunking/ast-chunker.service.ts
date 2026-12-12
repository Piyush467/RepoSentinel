import crypto from "node:crypto";
import type { ChunkType, SymbolKind } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import type { GeneratedCodeChunkDraft } from "../types.js";

export interface ChunkingFileInput {
  id: string;
  relativePath: string;
  language: string;
  isGenerated: boolean;
  isAnalyzable: boolean;
}

export interface ChunkingSymbolInput {
  id: string;
  fileId: string;
  name: string;
  qualifiedName: string;
  kind: SymbolKind;
  parentSymbolName: string | null;
  exported: boolean;
  startLine: number;
  endLine: number;
}

const AST_CHUNK_PRIORITY: Readonly<Partial<Record<SymbolKind, number>>> = {
  FUNCTION: 1,
  ARROW_FUNCTION: 1,
  CONSTRUCTOR: 2,
  METHOD: 2,
  CLASS: 3,
  INTERFACE: 4,
  TYPE_ALIAS: 4,
  ENUM: 4,
  VARIABLE: 5,
};

function mapSymbolKindToChunkType(kind: SymbolKind): ChunkType {
  switch (kind) {
    case "FUNCTION":
    case "ARROW_FUNCTION":
      return "FUNCTION";
    case "METHOD":
    case "CONSTRUCTOR":
      return "METHOD";
    case "CLASS":
      return "CLASS";
    case "INTERFACE":
      return "INTERFACE";
    case "TYPE_ALIAS":
      return "TYPE_ALIAS";
    case "ENUM":
      return "ENUM";
    default:
      return "MODULE_DECLARATION";
  }
}

/**
 * Generates a deterministic RFC 4122-compatible UUID string from SHA-256 input
 * so Qdrant point IDs remain idempotent across re-indexing and retries.
 */
export function buildDeterministicPointUuid(identityKey: string): string {
  const hash = crypto.createHash("sha256").update(identityKey).digest("hex");
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `8${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function splitLinesIntoBoundedWindows(params: {
  lines: string[];
  sliceStartLine: number;
  sliceEndLine: number;
  maxChars: number;
  overlapLines: number;
}): Array<{ startLine: number; endLine: number; bodyText: string }> {
  const { lines, sliceStartLine, sliceEndLine, maxChars, overlapLines } = params;
  const segments: Array<{ startLine: number; endLine: number; bodyText: string }> = [];

  let cursor = sliceStartLine;
  while (cursor <= sliceEndLine) {
    let charCount = 0;
    let end = cursor;

    while (end <= sliceEndLine) {
      const lineLen = (lines[end - 1] ?? "").length + 1;
      if (end > cursor && charCount + lineLen > maxChars) {
        end -= 1;
        break;
      }
      charCount += lineLen;
      if (end === sliceEndLine) break;
      end += 1;
    }

    const bodyText = lines.slice(cursor - 1, end).join("\n");
    segments.push({
      startLine: cursor,
      endLine: end,
      bodyText,
    });

    if (end >= sliceEndLine) break;
    const nextStart = Math.max(cursor + 1, end - overlapLines + 1);
    cursor = nextStart;
  }

  return segments;
}

function formatChunkHeader(params: {
  relativePath: string;
  language: string;
  qualifiedName: string | null;
  chunkType: ChunkType;
  startLine: number;
  endLine: number;
  importContext: string;
}): string {
  const lines = [
    `// File: ${params.relativePath}:${params.startLine}-${params.endLine} (${params.language})`,
  ];
  if (params.qualifiedName) {
    lines.push(`// Symbol: ${params.qualifiedName} [${params.chunkType}]`);
  }
  if (params.importContext) {
    lines.push(params.importContext);
  }
  return lines.join("\n");
}

function extractCompactImportContext(lines: string[], symbols: ChunkingSymbolInput[]): string {
  const importLines = symbols
    .filter((s) => s.kind === "IMPORT")
    .slice(0, 6)
    .map((s) => lines[s.startLine - 1]?.trim())
    .filter((l): l is string => Boolean(l));

  if (importLines.length === 0) return "";
  const joined = importLines.join("\n");
  return joined.length > 350 ? `${joined.slice(0, 347)}...` : joined;
}

export function generateAstAwareChunks(params: {
  repositoryId: string;
  file: ChunkingFileInput;
  sanitizedContent: string;
  symbols: ChunkingSymbolInput[];
  maxChunkChars?: number;
  overlapLines?: number;
}): GeneratedCodeChunkDraft[] {
  const { repositoryId, file, sanitizedContent, symbols } = params;
  if (file.isGenerated || !file.isAnalyzable || !sanitizedContent.trim()) {
    return [];
  }

  const maxChunkChars = params.maxChunkChars ?? env.RAG_MAX_CHUNK_CHARS;
  const overlapLines = params.overlapLines ?? env.RAG_CHUNK_OVERLAP_LINES;
  const lines = sanitizedContent.split(/\r\n|\r|\n/);
  const totalLines = lines.length;
  const importContext = extractCompactImportContext(lines, symbols);

  const chunks: GeneratedCodeChunkDraft[] = [];
  const coveredLineSet = new Set<number>();

  // Sort symbols by priority hierarchy (functions -> methods -> classes -> interfaces/types -> variables)
  const chunkableSymbols = symbols
    .filter((s) => AST_CHUNK_PRIORITY[s.kind] !== undefined)
    .sort((a, b) => {
      const pa = AST_CHUNK_PRIORITY[a.kind] ?? 99;
      const pb = AST_CHUNK_PRIORITY[b.kind] ?? 99;
      return pa - pb || a.startLine - b.startLine;
    });

  // Identify classes that have child methods so huge classes don't emit duplicate overlapping full-class text
  const childMethodCountsByClass = new Map<string, number>();
  for (const sym of chunkableSymbols) {
    if ((sym.kind === "METHOD" || sym.kind === "CONSTRUCTOR") && sym.parentSymbolName) {
      childMethodCountsByClass.set(
        sym.parentSymbolName,
        (childMethodCountsByClass.get(sym.parentSymbolName) ?? 0) + 1,
      );
    }
  }

  for (const sym of chunkableSymbols) {
    const startLine = Math.max(1, sym.startLine);
    const endLine = Math.min(totalLines, Math.max(startLine, sym.endLine));
    const rawSlice = lines.slice(startLine - 1, endLine).join("\n");
    if (!rawSlice.trim()) continue;

    // Avoid redundant outer chunk if a class has child methods AND exceeds single chunk limit;
    // instead emit a compact class declaration signature chunk (methods are already chunked separately).
    let effectiveEndLine = endLine;
    const isLargeClassWithMethods =
      sym.kind === "CLASS" &&
      (childMethodCountsByClass.get(sym.name) ?? 0) > 0 &&
      rawSlice.length > maxChunkChars;

    if (isLargeClassWithMethods) {
      const firstBodyLine = Math.min(endLine, startLine + 12);
      effectiveEndLine = firstBodyLine;
    }

    const chunkType = mapSymbolKindToChunkType(sym.kind);
    const windows = splitLinesIntoBoundedWindows({
      lines,
      sliceStartLine: startLine,
      sliceEndLine: effectiveEndLine,
      maxChars: maxChunkChars,
      overlapLines,
    });

    windows.forEach((win, partIdx) => {
      const header = formatChunkHeader({
        relativePath: file.relativePath,
        language: file.language,
        qualifiedName: sym.qualifiedName,
        chunkType,
        startLine: win.startLine,
        endLine: win.endLine,
        importContext,
      });
      const chunkText = `${header}\n${win.bodyText}`;
      const contentHash = crypto.createHash("sha256").update(chunkText).digest("hex");
      const qdrantPointId = buildDeterministicPointUuid(
        `${repositoryId}|${file.id}|${chunkType}|${sym.qualifiedName}|${win.startLine}|${partIdx}`,
      );

      chunks.push({
        fileId: file.id,
        symbolId: sym.id,
        qdrantPointId,
        relativePath: file.relativePath,
        language: file.language,
        symbolName: sym.name,
        qualifiedName: sym.qualifiedName,
        symbolKind: sym.kind,
        parentSymbolName: sym.parentSymbolName,
        exported: sym.exported,
        chunkType,
        startLine: win.startLine,
        endLine: win.endLine,
        contentHash,
        tokenEstimate: estimateTokens(chunkText),
        chunkText,
      });

      for (let ln = win.startLine; ln <= win.endLine; ln++) {
        coveredLineSet.add(ln);
      }
    });
  }

  // Fallback line-based chunking when no AST chunks were emitted (or for unsupported text languages)
  if (chunks.length === 0) {
    const windows = splitLinesIntoBoundedWindows({
      lines,
      sliceStartLine: 1,
      sliceEndLine: totalLines,
      maxChars: maxChunkChars,
      overlapLines,
    });

    windows.forEach((win, partIdx) => {
      if (!win.bodyText.trim()) return;
      const header = formatChunkHeader({
        relativePath: file.relativePath,
        language: file.language,
        qualifiedName: null,
        chunkType: "FILE_SECTION",
        startLine: win.startLine,
        endLine: win.endLine,
        importContext: "",
      });
      const chunkText = `${header}\n${win.bodyText}`;
      const contentHash = crypto.createHash("sha256").update(chunkText).digest("hex");
      const qdrantPointId = buildDeterministicPointUuid(
        `${repositoryId}|${file.id}|FILE_SECTION|${win.startLine}|${partIdx}`,
      );

      chunks.push({
        fileId: file.id,
        symbolId: null,
        qdrantPointId,
        relativePath: file.relativePath,
        language: file.language,
        symbolName: null,
        qualifiedName: null,
        symbolKind: null,
        parentSymbolName: null,
        exported: false,
        chunkType: "FILE_SECTION",
        startLine: win.startLine,
        endLine: win.endLine,
        contentHash,
        tokenEstimate: estimateTokens(chunkText),
        chunkText,
      });
    });
  }

  // Sort deterministically by line range
  return chunks.sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
}
