import type { DependencyType, SymbolKind } from "@reposentinel/shared";

export type SupportedParserLanguage = "javascript" | "typescript" | "tsx" | "python";

export interface ExtractedSymbolDraft {
  tempId: string;
  parentTempId: string | null;
  parentSymbolName: string | null;
  name: string;
  kind: SymbolKind;
  language: string;
  relativePath: string;
  qualifiedName: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  exported: boolean;
  isDefaultExport: boolean;
  signature: string | null;
  identityHash: string;
}

export interface ExtractedImportDraft {
  sourcePath: string;
  rawSpecifier: string;
  importedNames: string[];
  dependencyType: DependencyType;
  startLine: number;
  startColumn: number;
  isSupportedPattern: boolean;
  pythonLeadingDots?: number;
  pythonModuleName?: string;
}

export interface ParsedFileResult {
  parserLanguage: SupportedParserLanguage;
  displayLanguage: string;
  hasSyntaxErrors: boolean;
  symbols: ExtractedSymbolDraft[];
  imports: ExtractedImportDraft[];
}
