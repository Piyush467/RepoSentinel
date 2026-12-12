import fs from "node:fs/promises";
import type Parser from "web-tree-sitter";
import { env } from "../../../config/env.js";
import { extractJsTsFromTree } from "../symbols/js-ts-extractor.js";
import { extractPythonFromTree } from "../symbols/python-extractor.js";
import type { ParsedFileResult, SupportedParserLanguage } from "../types.js";
import {
  createConfiguredParser,
  getDisplayLanguage,
  resolveParserLanguage,
} from "./tree-sitter-loader.js";

export interface ParseSourceInput {
  relativePath: string;
  extension: string;
  sourceCode: string;
}

export function isSupportedAstExtension(extension: string): boolean {
  return resolveParserLanguage(extension) !== null;
}

export function parseSourceCode(
  parserLanguage: SupportedParserLanguage,
  relativePath: string,
  sourceCode: string,
  parserFactory: (lang: SupportedParserLanguage) => Promise<Parser> = createConfiguredParser,
): Promise<ParsedFileResult> {
  return (async () => {
    const parser = await parserFactory(parserLanguage);
    const tree = parser.parse(sourceCode);

    try {
      const displayLanguage = getDisplayLanguage(parserLanguage);
      const hasSyntaxErrors = tree.rootNode.hasError;

      const extracted =
        parserLanguage === "python"
          ? extractPythonFromTree(tree.rootNode, relativePath)
          : extractJsTsFromTree(tree.rootNode, relativePath, displayLanguage);

      return {
        parserLanguage,
        displayLanguage,
        hasSyntaxErrors,
        symbols: extracted.symbols,
        imports: extracted.imports,
      };
    } finally {
      tree.delete();
      parser.delete();
    }
  })();
}

export async function parseRepositorySourceFile(params: {
  absolutePath: string;
  relativePath: string;
  extension: string;
  maxFileBytes?: number;
}): Promise<ParsedFileResult | null> {
  const parserLanguage = resolveParserLanguage(params.extension);
  if (!parserLanguage) {
    return null;
  }

  const maxFileBytes = params.maxFileBytes ?? env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
  const stats = await fs.lstat(params.absolutePath);
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size > maxFileBytes) {
    return null;
  }

  const buffer = await fs.readFile(params.absolutePath);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const sourceCode = decoder.decode(buffer);

  return parseSourceCode(parserLanguage, params.relativePath, sourceCode);
}
