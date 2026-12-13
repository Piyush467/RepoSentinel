import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { PatchValidationStatus } from "@reposentinel/shared";
import { env } from "../../../config/env.js";
import { parseSourceCode, resolveParserLanguage } from "../../code-intelligence/index.js";
import { isSensitiveFilePath, sanitizeSourceTextForRag } from "../../rag/index.js";
import {
  assertStrictChildWithinBase,
  resolveRepositoryStorageDir,
} from "../../repository-ingestion/storage.service.js";

export const MAX_PATCH_REPLACEMENT_CHARS = 12_000;
export const MAX_PATCH_REPLACEMENT_LINES = 300;

export function computeSha256(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

export async function readSafeRepositoryFile(
  repositoryId: string,
  relativePath: string,
): Promise<{
  content: string;
  lines: string[];
  contentHash: string;
  redactedLineCount: number;
} | null> {
  if (isSensitiveFilePath(relativePath).sensitive) {
    return null;
  }

  const repoRootDir = resolveRepositoryStorageDir(repositoryId);
  const fullPath = path.join(repoRootDir, relativePath);
  assertStrictChildWithinBase(repoRootDir, fullPath);

  const stats = await fs.lstat(fullPath);
  if (
    stats.isSymbolicLink() ||
    !stats.isFile() ||
    stats.size > env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024
  ) {
    return null;
  }

  const buffer = await fs.readFile(fullPath);
  if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) {
    return null;
  }

  const rawContent = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  const sanitized = sanitizeSourceTextForRag({
    relativePath,
    content: rawContent,
  });

  if (sanitized.excluded) {
    return null;
  }

  const contentHash = computeSha256(rawContent);
  const lines = sanitized.sanitizedContent.split(/\r\n|\r|\n/);

  return {
    content: sanitized.sanitizedContent,
    lines,
    contentHash,
    redactedLineCount: sanitized.redactedLineCount,
  };
}

export function generateUnifiedDiff(params: {
  relativePath: string;
  fullOriginalLines: string[];
  startLine: number;
  endLine: number;
  proposedReplacement: string;
}): string {
  const { relativePath, fullOriginalLines, startLine, endLine, proposedReplacement } = params;
  const oldChunkLines = fullOriginalLines.slice(startLine - 1, endLine);
  const newChunkLines = proposedReplacement.split(/\r\n|\r|\n/);

  const contextBeforeStart = Math.max(1, startLine - 3);
  const contextBefore = fullOriginalLines.slice(contextBeforeStart - 1, startLine - 1);
  const contextAfterEnd = Math.min(fullOriginalLines.length, endLine + 3);
  const contextAfter = fullOriginalLines.slice(endLine, contextAfterEnd);

  const oldCount = contextBefore.length + oldChunkLines.length + contextAfter.length;
  const newCount = contextBefore.length + newChunkLines.length + contextAfter.length;

  const lines: string[] = [
    `--- a/${relativePath}`,
    `+++ b/${relativePath}`,
    `@@ -${contextBeforeStart},${oldCount} +${contextBeforeStart},${newCount} @@`,
    ...contextBefore.map((l) => ` ${l}`),
    ...oldChunkLines.map((l) => `-${l}`),
    ...newChunkLines.map((l) => `+${l}`),
    ...contextAfter.map((l) => ` ${l}`),
  ];

  return lines.join("\n");
}

export interface SafePatchValidationResult {
  validationStatus: PatchValidationStatus;
  validationMessage: string;
  syntaxChecked: boolean;
  syntaxValid: boolean | null;
}

export async function validateProposedPatchSafely(params: {
  repositoryId: string;
  relativePath: string;
  originalContentHash: string;
  startLine: number;
  endLine: number;
  proposedReplacement: string;
  unifiedDiff: string;
}): Promise<SafePatchValidationResult> {
  if (isSensitiveFilePath(params.relativePath).sensitive) {
    return {
      validationStatus: "REJECTED",
      validationMessage: "Target file is sensitive or excluded from patch proposals.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  if (params.proposedReplacement.length > MAX_PATCH_REPLACEMENT_CHARS) {
    return {
      validationStatus: "REJECTED",
      validationMessage: `Proposed replacement exceeds ${MAX_PATCH_REPLACEMENT_CHARS} character safety bound.`,
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  const replacementLineCount = params.proposedReplacement.split(/\r\n|\r|\n/).length;
  if (replacementLineCount > MAX_PATCH_REPLACEMENT_LINES) {
    return {
      validationStatus: "REJECTED",
      validationMessage: `Proposed replacement exceeds ${MAX_PATCH_REPLACEMENT_LINES} line safety bound.`,
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  if (!params.unifiedDiff.includes("--- a/") || !params.unifiedDiff.includes("+++ b/")) {
    return {
      validationStatus: "REJECTED",
      validationMessage: "Unified diff structure is invalid.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  const repoRootDir = resolveRepositoryStorageDir(params.repositoryId);
  const fullPath = path.join(repoRootDir, params.relativePath);
  try {
    assertStrictChildWithinBase(repoRootDir, fullPath);
  } catch {
    return {
      validationStatus: "REJECTED",
      validationMessage: "Patch target path escapes repository storage root.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  let fileData: Awaited<ReturnType<typeof readSafeRepositoryFile>>;
  try {
    fileData = await readSafeRepositoryFile(params.repositoryId, params.relativePath);
  } catch {
    fileData = null;
  }

  if (!fileData) {
    return {
      validationStatus: "STALE",
      validationMessage:
        "Target file no longer exists on disk or is excluded; patch is marked STALE.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  if (fileData.contentHash !== params.originalContentHash) {
    return {
      validationStatus: "STALE",
      validationMessage:
        "Source file content hash has changed since this patch was proposed; patch is STALE.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  if (fileData.redactedLineCount > 0) {
    return {
      validationStatus: "REJECTED",
      validationMessage:
        "Target file contains redacted credential lines; patch generation/validation refused for secret safety.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  if (
    params.startLine < 1 ||
    params.endLine < params.startLine ||
    params.endLine > fileData.lines.length
  ) {
    return {
      validationStatus: "REJECTED",
      validationMessage: "Patch line range is out of bounds for the current source file.",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  const ext = path.posix.extname(params.relativePath.replace(/\\/g, "/")).toLowerCase();
  const parserLang = resolveParserLanguage(ext);
  if (!parserLang) {
    return {
      validationStatus: "VALID",
      validationMessage:
        "Hash, path containment, and diff structure verified (Tree-sitter syntax check not applicable for this file type; semantic correctness is not guaranteed).",
      syntaxChecked: false,
      syntaxValid: null,
    };
  }

  const candidateLines = [
    ...fileData.lines.slice(0, params.startLine - 1),
    ...params.proposedReplacement.split(/\r\n|\r|\n/),
    ...fileData.lines.slice(params.endLine),
  ];
  const candidateSource = candidateLines.join("\n");

  const parsed = await parseSourceCode(parserLang, params.relativePath, candidateSource);
  if (parsed.hasSyntaxErrors) {
    return {
      validationStatus: "SYNTAX_INVALID",
      validationMessage: `Tree-sitter (${parsed.displayLanguage}) detected syntax errors in the proposed file content.`,
      syntaxChecked: true,
      syntaxValid: false,
    };
  }

  return {
    validationStatus: "VALID",
    validationMessage: `Hash, path containment, diff structure, and Tree-sitter (${parsed.displayLanguage}) syntax passed. Note: syntax validation does not guarantee runtime correctness; changes are NOT applied.`,
    syntaxChecked: true,
    syntaxValid: true,
  };
}
