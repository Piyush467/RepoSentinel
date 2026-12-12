import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { DependencyResolutionStatus, DependencyType } from "@reposentinel/shared";
import type { ExtractedImportDraft } from "../types.js";

export interface IndexedRepoFile {
  id: string;
  relativePath: string;
  language: string;
}

export interface TsConfigPathMapping {
  baseUrl: string;
  paths: Array<{
    pattern: string;
    prefix: string;
    suffix: string;
    targets: string[];
  }>;
}

export interface ResolvedDependencyDraft {
  sourceFileId: string;
  targetFileId: string | null;
  sourcePath: string;
  targetPath: string | null;
  rawSpecifier: string;
  importedNames: string[];
  dependencyType: DependencyType;
  resolutionStatus: DependencyResolutionStatus;
  startLine: number;
  startColumn: number;
  identityHash: string;
}

const JS_TS_TRY_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
];

const JS_EXTENSION_REMAP: Readonly<Record<string, string[]>> = {
  ".js": [".ts", ".tsx", ".js", ".jsx"],
  ".jsx": [".tsx", ".jsx", ".ts", ".js"],
  ".mjs": [".mts", ".mjs"],
  ".cjs": [".cts", ".cjs"],
};

function stripJsonCommentsAndTrailingCommas(raw: string): string {
  let result = "";
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const next = raw[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        result += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }

    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 1;
      continue;
    }

    result += ch;
  }

  return result.replace(/,\s*([}\]])/g, "$1");
}

export function parseTsConfigContent(rawContent: string): TsConfigPathMapping | null {
  try {
    const cleaned = stripJsonCommentsAndTrailingCommas(rawContent);
    const parsed = JSON.parse(cleaned) as {
      compilerOptions?: {
        baseUrl?: unknown;
        paths?: unknown;
      };
    };

    const compilerOptions = parsed?.compilerOptions;
    if (!compilerOptions || typeof compilerOptions !== "object") {
      return null;
    }

    const baseUrl =
      typeof compilerOptions.baseUrl === "string"
        ? compilerOptions.baseUrl.replace(/^\.\//, "").replace(/\/+$/, "")
        : "";

    const rawPaths = compilerOptions.paths;
    const paths: TsConfigPathMapping["paths"] = [];

    if (rawPaths && typeof rawPaths === "object" && !Array.isArray(rawPaths)) {
      for (const [pattern, rawTargets] of Object.entries(rawPaths)) {
        if (!Array.isArray(rawTargets)) continue;
        const targets = rawTargets.filter((t): t is string => typeof t === "string");
        if (targets.length === 0) continue;

        const starIndex = pattern.indexOf("*");
        if (starIndex === -1) {
          paths.push({ pattern, prefix: pattern, suffix: "", targets });
        } else {
          paths.push({
            pattern,
            prefix: pattern.slice(0, starIndex),
            suffix: pattern.slice(starIndex + 1),
            targets,
          });
        }
      }
    }

    if (!baseUrl && paths.length === 0) {
      return null;
    }

    return { baseUrl, paths };
  } catch {
    return null;
  }
}

export async function loadRepositoryTsConfig(
  repositoryRootDir: string,
): Promise<TsConfigPathMapping | null> {
  for (const filename of ["tsconfig.json", "jsconfig.json"]) {
    const fullPath = path.join(repositoryRootDir, filename);
    try {
      const stats = await fs.lstat(fullPath);
      if (!stats.isFile() || stats.isSymbolicLink() || stats.size > 512 * 1024) {
        continue;
      }
      const raw = await fs.readFile(fullPath, "utf8");
      const parsed = parseTsConfigContent(raw);
      if (parsed) return parsed;
    } catch {
      // Ignore missing or unreadable config
    }
  }
  return null;
}

function normalizePosixRelPath(candidate: string): string | null {
  const normalized = path.posix.normalize(candidate.replace(/\\/g, "/"));
  if (
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/")
  ) {
    return null;
  }
  return normalized.replace(/^\.\//, "");
}

function tryResolveJsTsCandidate(
  candidatePosixPath: string,
  fileMap: ReadonlyMap<string, IndexedRepoFile>,
): IndexedRepoFile | null {
  const normalized = normalizePosixRelPath(candidatePosixPath);
  if (!normalized) return null;

  const exact = fileMap.get(normalized);
  if (exact) return exact;

  const ext = path.posix.extname(normalized);
  if (ext && JS_EXTENSION_REMAP[ext]) {
    const stem = normalized.slice(0, -ext.length);
    for (const mappedExt of JS_EXTENSION_REMAP[ext]!) {
      const match = fileMap.get(`${stem}${mappedExt}`);
      if (match) return match;
    }
  }

  for (const tryExt of JS_TS_TRY_EXTENSIONS) {
    const withExt = fileMap.get(`${normalized}${tryExt}`);
    if (withExt) return withExt;
  }

  for (const tryExt of [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs"]) {
    const indexMatch = fileMap.get(path.posix.join(normalized, `index${tryExt}`));
    if (indexMatch) return indexMatch;
  }

  return null;
}

function resolveJsTsImport(
  imp: ExtractedImportDraft,
  fileMap: ReadonlyMap<string, IndexedRepoFile>,
  tsConfig: TsConfigPathMapping | null,
): { status: DependencyResolutionStatus; target: IndexedRepoFile | null } {
  if (!imp.isSupportedPattern) {
    return { status: "UNSUPPORTED", target: null };
  }

  const specifier = imp.rawSpecifier.trim();
  if (!specifier) {
    return { status: "UNRESOLVED", target: null };
  }

  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const sourceDir = path.posix.dirname(imp.sourcePath);
    const joined = path.posix.join(sourceDir === "." ? "" : sourceDir, specifier);
    const resolved = tryResolveJsTsCandidate(joined, fileMap);
    return resolved
      ? { status: "INTERNAL_RESOLVED", target: resolved }
      : { status: "UNRESOLVED", target: null };
  }

  if (specifier.startsWith("/")) {
    return { status: "UNRESOLVED", target: null };
  }

  if (tsConfig) {
    let matchedAliasPattern = false;

    for (const entry of tsConfig.paths) {
      if (entry.pattern.includes("*")) {
        if (
          specifier.startsWith(entry.prefix) &&
          specifier.endsWith(entry.suffix) &&
          specifier.length >= entry.prefix.length + entry.suffix.length
        ) {
          matchedAliasPattern = true;
          const captured = specifier.slice(
            entry.prefix.length,
            specifier.length - entry.suffix.length,
          );
          for (const rawTarget of entry.targets) {
            const replaced = rawTarget.replace("*", captured).replace(/^\.\//, "");
            const withBase = tsConfig.baseUrl
              ? path.posix.join(tsConfig.baseUrl, replaced)
              : replaced;
            const resolved = tryResolveJsTsCandidate(withBase, fileMap);
            if (resolved) {
              return { status: "INTERNAL_RESOLVED", target: resolved };
            }
          }
        }
      } else if (specifier === entry.pattern) {
        matchedAliasPattern = true;
        for (const rawTarget of entry.targets) {
          const cleanTarget = rawTarget.replace(/^\.\//, "");
          const withBase = tsConfig.baseUrl
            ? path.posix.join(tsConfig.baseUrl, cleanTarget)
            : cleanTarget;
          const resolved = tryResolveJsTsCandidate(withBase, fileMap);
          if (resolved) {
            return { status: "INTERNAL_RESOLVED", target: resolved };
          }
        }
      }
    }

    if (matchedAliasPattern) {
      return { status: "UNRESOLVED", target: null };
    }

    if (tsConfig.baseUrl) {
      const baseCandidate = path.posix.join(tsConfig.baseUrl, specifier);
      const resolved = tryResolveJsTsCandidate(baseCandidate, fileMap);
      if (resolved) {
        return { status: "INTERNAL_RESOLVED", target: resolved };
      }
    }
  }

  return { status: "EXTERNAL_PACKAGE", target: null };
}

function tryResolvePythonModulePath(
  baseDir: string,
  moduleDottedName: string,
  fileMap: ReadonlyMap<string, IndexedRepoFile>,
): IndexedRepoFile | null {
  const modPath = moduleDottedName.replace(/\./g, "/");
  const joined = baseDir && baseDir !== "." ? path.posix.join(baseDir, modPath) : modPath;

  const candidates = [`${joined}.py`, `${joined}/__init__.py`];
  for (const candidate of candidates) {
    const normalized = normalizePosixRelPath(candidate);
    if (normalized) {
      const match = fileMap.get(normalized);
      if (match) return match;
    }
  }

  return null;
}

function resolvePythonImport(
  imp: ExtractedImportDraft,
  fileMap: ReadonlyMap<string, IndexedRepoFile>,
): { status: DependencyResolutionStatus; target: IndexedRepoFile | null } {
  if (!imp.isSupportedPattern) {
    return { status: "UNSUPPORTED", target: null };
  }

  const leadingDots = imp.pythonLeadingDots ?? 0;
  const moduleName = imp.pythonModuleName ?? "";

  if (leadingDots >= 1) {
    const sourceDir = path.posix.dirname(imp.sourcePath);
    const dirSegments = sourceDir === "." ? [] : sourceDir.split("/");
    const climbCount = leadingDots - 1;

    if (climbCount > dirSegments.length) {
      return { status: "UNRESOLVED", target: null };
    }

    const baseDir = dirSegments.slice(0, dirSegments.length - climbCount).join("/");

    if (moduleName) {
      const resolved = tryResolvePythonModulePath(baseDir, moduleName, fileMap);
      if (resolved) return { status: "INTERNAL_RESOLVED", target: resolved };

      for (const imported of imp.importedNames) {
        if (imported !== "*" && !imported.includes(" ")) {
          const nested = tryResolvePythonModulePath(baseDir, `${moduleName}.${imported}`, fileMap);
          if (nested) return { status: "INTERNAL_RESOLVED", target: nested };
        }
      }
      return { status: "UNRESOLVED", target: null };
    }

    // e.g. `from . import utils`
    for (const imported of imp.importedNames) {
      const cleanName = imported.split(" as ")[0]?.trim();
      if (cleanName && cleanName !== "*") {
        const siblingMatch = tryResolvePythonModulePath(baseDir, cleanName, fileMap);
        if (siblingMatch) return { status: "INTERNAL_RESOLVED", target: siblingMatch };
      }
    }

    const packageInit = normalizePosixRelPath(baseDir ? `${baseDir}/__init__.py` : "__init__.py");
    if (packageInit) {
      const match = fileMap.get(packageInit);
      if (match) return { status: "INTERNAL_RESOLVED", target: match };
    }

    return { status: "UNRESOLVED", target: null };
  }

  if (!moduleName) {
    return { status: "UNRESOLVED", target: null };
  }

  for (const prefix of ["", "src"]) {
    const direct = tryResolvePythonModulePath(prefix, moduleName, fileMap);
    if (direct) return { status: "INTERNAL_RESOLVED", target: direct };

    for (const imported of imp.importedNames) {
      const cleanName = imported.split(" as ")[0]?.trim();
      if (cleanName && cleanName !== "*") {
        const sub = tryResolvePythonModulePath(prefix, `${moduleName}.${cleanName}`, fileMap);
        if (sub) return { status: "INTERNAL_RESOLVED", target: sub };
      }
    }
  }

  return { status: "EXTERNAL_PACKAGE", target: null };
}

export function resolveRepositoryImports(params: {
  files: IndexedRepoFile[];
  extractedImports: ExtractedImportDraft[];
  tsConfig: TsConfigPathMapping | null;
}): ResolvedDependencyDraft[] {
  const fileMap = new Map<string, IndexedRepoFile>();
  for (const file of params.files) {
    fileMap.set(file.relativePath, file);
  }

  const occurrenceCounter = new Map<string, number>();
  const resolved: ResolvedDependencyDraft[] = [];

  for (const imp of params.extractedImports) {
    const sourceFile = fileMap.get(imp.sourcePath);
    if (!sourceFile) continue;

    const isPython =
      imp.dependencyType === "PYTHON_IMPORT" || imp.dependencyType === "PYTHON_FROM_IMPORT";

    const outcome = isPython
      ? resolvePythonImport(imp, fileMap)
      : resolveJsTsImport(imp, fileMap, params.tsConfig);

    const dedupKey = `${imp.sourcePath}|${imp.dependencyType}|${imp.rawSpecifier}|${imp.startLine}:${imp.startColumn}`;
    const occurrence = (occurrenceCounter.get(dedupKey) ?? 0) + 1;
    occurrenceCounter.set(dedupKey, occurrence);

    const identityHash = crypto
      .createHash("sha256")
      .update(`${dedupKey}|${occurrence}`)
      .digest("hex")
      .slice(0, 32);

    resolved.push({
      sourceFileId: sourceFile.id,
      targetFileId: outcome.target?.id ?? null,
      sourcePath: sourceFile.relativePath,
      targetPath: outcome.target?.relativePath ?? null,
      rawSpecifier: imp.rawSpecifier,
      importedNames: imp.importedNames,
      dependencyType: imp.dependencyType,
      resolutionStatus: outcome.status,
      startLine: imp.startLine,
      startColumn: imp.startColumn,
      identityHash,
    });
  }

  return resolved;
}
