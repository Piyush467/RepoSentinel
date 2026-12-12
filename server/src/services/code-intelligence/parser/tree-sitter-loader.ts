import { createRequire } from "node:module";
import path from "node:path";
import Parser from "web-tree-sitter";
import type { SupportedParserLanguage } from "../types.js";

const require = createRequire(import.meta.url);

const WASM_FILE_BY_LANGUAGE: Readonly<Record<SupportedParserLanguage, string>> = {
  javascript: "tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript.wasm",
  tsx: "tree-sitter-tsx.wasm",
  python: "tree-sitter-python.wasm",
};

const DISPLAY_LANGUAGE_BY_PARSER: Readonly<Record<SupportedParserLanguage, string>> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  tsx: "TypeScript",
  python: "Python",
};

const EXTENSION_TO_PARSER_LANGUAGE: Readonly<Record<string, SupportedParserLanguage>> = {
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".py": "python",
  ".pyi": "python",
};

export const PARSER_VERSION = "web-tree-sitter-0.24.7";

let initPromise: Promise<void> | null = null;
const loadedLanguages = new Map<SupportedParserLanguage, Promise<Parser.Language>>();

function getWasmDirectory(): string {
  const pkgPath = require.resolve("tree-sitter-wasms/package.json");
  return path.join(path.dirname(pkgPath), "out");
}

async function ensureRuntimeInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = Parser.init().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  await initPromise;
}

export function resolveParserLanguage(extension: string): SupportedParserLanguage | null {
  return EXTENSION_TO_PARSER_LANGUAGE[extension.toLowerCase()] ?? null;
}

export function getDisplayLanguage(parserLanguage: SupportedParserLanguage): string {
  return DISPLAY_LANGUAGE_BY_PARSER[parserLanguage];
}

export async function getTreeSitterLanguage(
  language: SupportedParserLanguage,
): Promise<Parser.Language> {
  await ensureRuntimeInitialized();

  const cached = loadedLanguages.get(language);
  if (cached) {
    return cached;
  }

  const wasmPath = path.join(getWasmDirectory(), WASM_FILE_BY_LANGUAGE[language]);
  const loadPromise = Parser.Language.load(wasmPath).catch((error) => {
    loadedLanguages.delete(language);
    throw error;
  });

  loadedLanguages.set(language, loadPromise);
  return loadPromise;
}

export async function createConfiguredParser(language: SupportedParserLanguage): Promise<Parser> {
  const tsLanguage = await getTreeSitterLanguage(language);
  const parser = new Parser();
  parser.setLanguage(tsLanguage);
  return parser;
}
