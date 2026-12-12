import crypto from "node:crypto";
import type { SymbolKind } from "@reposentinel/shared";
import type Parser from "web-tree-sitter";

export function toCompactSignature(rawText: string, maxLength = 200): string {
  const collapsed = rawText.replace(/\s+/g, " ").trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return `${collapsed.slice(0, maxLength - 3)}...`;
}

export function extractHeaderSignature(node: Parser.SyntaxNode, maxLength = 200): string {
  const body = node.childForFieldName("body");
  if (body && body.startIndex > node.startIndex) {
    const headerSlice = node.text.slice(0, body.startIndex - node.startIndex);
    return toCompactSignature(headerSlice, maxLength);
  }
  return toCompactSignature(node.text, maxLength);
}

export function getNodeLocation(node: Parser.SyntaxNode): {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
} {
  return {
    startLine: node.startPosition.row + 1,
    startColumn: node.startPosition.column + 1,
    endLine: node.endPosition.row + 1,
    endColumn: node.endPosition.column + 1,
  };
}

export function buildSymbolIdentityHash(input: {
  relativePath: string;
  kind: SymbolKind;
  qualifiedName: string;
  startLine: number;
  startColumn: number;
  occurrence: number;
}): string {
  const raw = `${input.relativePath}|${input.kind}|${input.qualifiedName}|${input.startLine}:${input.startColumn}|${input.occurrence}`;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export function stripStringQuotes(rawLiteral: string): string {
  if (rawLiteral.length >= 2) {
    const first = rawLiteral[0];
    const last = rawLiteral[rawLiteral.length - 1];
    if (
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === "`" && last === "`")
    ) {
      return rawLiteral.slice(1, -1);
    }
  }
  return rawLiteral;
}
