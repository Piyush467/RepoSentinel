import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env.js";
import { isIgnoredDirectoryName } from "../repository-ingestion/ignore-rules.js";
import { assertStrictChildWithinBase } from "../repository-ingestion/storage.service.js";
import type { NormalizedPackageDependency } from "./types.js";

const SUPPORTED_MANIFEST_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "requirements.txt",
  "poetry.lock",
  "cargo.lock",
  "go.sum",
]);

function dedupeDeps(deps: NormalizedPackageDependency[]): NormalizedPackageDependency[] {
  const seen = new Set<string>();
  const result: NormalizedPackageDependency[] = [];
  for (const dep of deps) {
    if (!dep.name || !dep.version) continue;
    const key = `${dep.ecosystem}|${dep.name}|${dep.version}|${dep.manifestPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(dep);
  }
  return result;
}

export function parsePackageLockJson(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  const parsed = JSON.parse(content) as {
    packages?: Record<string, { version?: unknown }>;
    dependencies?: Record<string, { version?: unknown; dependencies?: unknown }>;
  };

  const deps: NormalizedPackageDependency[] = [];

  if (parsed.packages && typeof parsed.packages === "object") {
    for (const [pkgPath, entry] of Object.entries(parsed.packages)) {
      if (!pkgPath || !entry || typeof entry.version !== "string") continue;
      // Extract deepest node_modules/<pkg> name
      const marker = "node_modules/";
      const lastIndex = pkgPath.lastIndexOf(marker);
      if (lastIndex === -1) continue;
      const pkgName = pkgPath.slice(lastIndex + marker.length).trim();
      if (!pkgName) continue;
      deps.push({
        ecosystem: "npm",
        name: pkgName,
        version: entry.version.trim(),
        manifestPath,
        startLine: 1,
      });
    }
  }

  function walkV1Deps(tree: Record<string, { version?: unknown; dependencies?: unknown }>): void {
    for (const [name, entry] of Object.entries(tree)) {
      if (entry && typeof entry.version === "string") {
        deps.push({
          ecosystem: "npm",
          name,
          version: entry.version.trim(),
          manifestPath,
          startLine: 1,
        });
      }
      if (entry?.dependencies && typeof entry.dependencies === "object") {
        walkV1Deps(
          entry.dependencies as Record<string, { version?: unknown; dependencies?: unknown }>,
        );
      }
    }
  }

  if (deps.length === 0 && parsed.dependencies && typeof parsed.dependencies === "object") {
    walkV1Deps(parsed.dependencies);
  }

  return dedupeDeps(deps);
}

export function parsePnpmLockYaml(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  const deps: NormalizedPackageDependency[] = [];
  const lines = content.split(/\r\n|\r|\n/);
  let currentSection: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Top-level YAML keys have 0 leading spaces
    if (!rawLine.startsWith(" ") && trimmed.endsWith(":")) {
      currentSection = trimmed.slice(0, -1);
      continue;
    }

    if (currentSection !== "packages" && currentSection !== "snapshots") continue;

    // Match indented map keys like:
    //   /@babel/core@7.24.0:
    //   '/lodash/4.17.21':
    //   lodash@4.17.21:
    //   lodash@4.17.21(peer@1.0.0):
    const leadingSpaces = rawLine.length - rawLine.trimStart().length;
    if (leadingSpaces !== 2 || !trimmed.endsWith(":")) continue;

    let entryKey = trimmed.slice(0, -1).trim();
    if (
      (entryKey.startsWith("'") && entryKey.endsWith("'")) ||
      (entryKey.startsWith('"') && entryKey.endsWith('"'))
    ) {
      entryKey = entryKey.slice(1, -1);
    }

    // Strip peer dependency suffix "(...)"
    const parenIdx = entryKey.indexOf("(");
    if (parenIdx !== -1) {
      entryKey = entryKey.slice(0, parenIdx);
    }

    if (entryKey.startsWith("/")) {
      entryKey = entryKey.slice(1);
    }

    // Handle v5 "/scope/pkg/1.2.3" or "/pkg/1.2.3" vs v6/v9 "scope/pkg@1.2.3" or "pkg@1.2.3"
    const atIdx = entryKey.lastIndexOf("@");
    if (atIdx > 0) {
      const name = entryKey.slice(0, atIdx);
      const version = entryKey.slice(atIdx + 1);
      if (name && /^\d+\.\d+\.\d+/.test(version)) {
        deps.push({
          ecosystem: "npm",
          name,
          version,
          manifestPath,
          startLine: i + 1,
        });
        continue;
      }
    }

    const slashIdx = entryKey.lastIndexOf("/");
    if (slashIdx > 0) {
      const name = entryKey.slice(0, slashIdx);
      const version = entryKey.slice(slashIdx + 1);
      if (name && /^\d+\.\d+\.\d+/.test(version)) {
        deps.push({
          ecosystem: "npm",
          name,
          version,
          manifestPath,
          startLine: i + 1,
        });
      }
    }
  }

  return dedupeDeps(deps);
}

export function parseYarnLock(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  const deps: NormalizedPackageDependency[] = [];
  const lines = content.split(/\r\n|\r|\n/);

  let currentNames: string[] = [];
  let blockStartLine = 1;

  function extractPackageNameFromYarnDescriptor(descriptor: string): string | null {
    const cleaned = descriptor.trim().replace(/^["']|["']$/g, "");
    if (!cleaned || cleaned === "__metadata") return null;
    // Yarn v1: "@scope/pkg@^1.0.0" or "lodash@^4.17.21"
    // Yarn berry: "@scope/pkg@npm:^1.0.0"
    const secondAt = cleaned.startsWith("@") ? cleaned.indexOf("@", 1) : cleaned.indexOf("@");
    if (secondAt <= 0) return null;
    return cleaned.slice(0, secondAt).trim();
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (!line.startsWith(" ") && trimmed.endsWith(":")) {
      const header = trimmed.slice(0, -1);
      currentNames = header
        .split(",")
        .map(extractPackageNameFromYarnDescriptor)
        .filter((n): n is string => Boolean(n));
      blockStartLine = i + 1;
      continue;
    }

    if (currentNames.length > 0) {
      // Matches both Yarn v1 (`version "1.2.3"`) and Berry (`version: 1.2.3`)
      const versionMatch = /^version:?\s+["']?([^\s"']+)["']?$/.exec(trimmed);
      if (versionMatch?.[1]) {
        const version = versionMatch[1];
        for (const name of currentNames) {
          deps.push({
            ecosystem: "npm",
            name,
            version,
            manifestPath,
            startLine: blockStartLine,
          });
        }
        currentNames = [];
      }
    }
  }

  return dedupeDeps(deps);
}

export function parseRequirementsTxt(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  const deps: NormalizedPackageDependency[] = [];
  const lines = content.split(/\r\n|\r|\n/);

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!.trim();
    if (!line || line.startsWith("#") || line.startsWith("-")) continue;

    const hashIdx = line.indexOf("#");
    if (hashIdx !== -1) {
      line = line.slice(0, hashIdx).trim();
    }
    const semiIdx = line.indexOf(";");
    if (semiIdx !== -1) {
      line = line.slice(0, semiIdx).trim();
    }
    // Strip continuation / --hash tokens
    line = line.split(/\s+--hash/)[0]?.trim() ?? "";

    // Match pinned versions like `django==4.2.1` or `requests[security]===2.31.0`
    const match = /^([A-Za-z0-9._-]+)(?:\[[^\]]+\])?\s*={2,3}\s*([A-Za-z0-9.+_-]+)/.exec(line);
    if (match?.[1] && match[2]) {
      deps.push({
        ecosystem: "PyPI",
        name: match[1].toLowerCase(),
        version: match[2],
        manifestPath,
        startLine: i + 1,
      });
    }
  }

  return dedupeDeps(deps);
}

function parseTomlPackageLock(
  content: string,
  manifestPath: string,
  ecosystem: "PyPI" | "crates.io",
): NormalizedPackageDependency[] {
  const deps: NormalizedPackageDependency[] = [];
  const lines = content.split(/\r\n|\r|\n/);
  let inPackageBlock = false;
  let currentName: string | null = null;
  let currentVersion: string | null = null;
  let blockStartLine = 1;

  const flush = () => {
    if (inPackageBlock && currentName && currentVersion) {
      deps.push({
        ecosystem,
        name: currentName,
        version: currentVersion,
        manifestPath,
        startLine: blockStartLine,
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed === "[[package]]") {
      flush();
      inPackageBlock = true;
      currentName = null;
      currentVersion = null;
      blockStartLine = i + 1;
      continue;
    }

    if (trimmed.startsWith("[") && trimmed !== "[[package]]") {
      flush();
      inPackageBlock = false;
      currentName = null;
      currentVersion = null;
      continue;
    }

    if (!inPackageBlock) continue;

    const nameMatch = /^name\s*=\s*["']([^"']+)["']/.exec(trimmed);
    if (nameMatch?.[1]) {
      currentName = nameMatch[1];
      continue;
    }

    const versionMatch = /^version\s*=\s*["']([^"']+)["']/.exec(trimmed);
    if (versionMatch?.[1]) {
      currentVersion = versionMatch[1];
    }
  }

  flush();
  return dedupeDeps(deps);
}

export function parsePoetryLock(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  return parseTomlPackageLock(content, manifestPath, "PyPI");
}

export function parseCargoLock(
  content: string,
  manifestPath: string,
): NormalizedPackageDependency[] {
  return parseTomlPackageLock(content, manifestPath, "crates.io");
}

export function parseGoSum(content: string, manifestPath: string): NormalizedPackageDependency[] {
  const deps: NormalizedPackageDependency[] = [];
  const lines = content.split(/\r\n|\r|\n/);

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;

    const moduleName = parts[0]!;
    let rawVersion = parts[1]!;
    if (rawVersion.endsWith("/go.mod")) {
      rawVersion = rawVersion.slice(0, -"/go.mod".length);
    }
    rawVersion = rawVersion.replace(/\+incompatible$/, "");
    // Strip leading v only? OSV Go ecosystem expects standard Go version WITH leading `v` (e.g. v1.2.3)
    if (!moduleName || !rawVersion) continue;

    deps.push({
      ecosystem: "Go",
      name: moduleName,
      version: rawVersion,
      manifestPath,
      startLine: i + 1,
    });
  }

  return dedupeDeps(deps);
}

export function parseDependencyManifestContent(
  manifestFileName: string,
  manifestRelativePath: string,
  content: string,
): NormalizedPackageDependency[] {
  switch (manifestFileName.toLowerCase()) {
    case "package-lock.json":
      return parsePackageLockJson(content, manifestRelativePath);
    case "pnpm-lock.yaml":
      return parsePnpmLockYaml(content, manifestRelativePath);
    case "yarn.lock":
      return parseYarnLock(content, manifestRelativePath);
    case "requirements.txt":
      return parseRequirementsTxt(content, manifestRelativePath);
    case "poetry.lock":
      return parsePoetryLock(content, manifestRelativePath);
    case "cargo.lock":
      return parseCargoLock(content, manifestRelativePath);
    case "go.sum":
      return parseGoSum(content, manifestRelativePath);
    default:
      return [];
  }
}

export async function discoverAndParseDependencyManifests(
  repositoryRootDir: string,
  maxSingleFileBytes = env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024,
): Promise<{ dependencies: NormalizedPackageDependency[]; manifestCount: number }> {
  const manifestPaths: string[] = [];

  async function walk(currentDir: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(currentDir, entry.name);
      assertStrictChildWithinBase(repositoryRootDir, fullPath);

      if (entry.isDirectory()) {
        if (isIgnoredDirectoryName(entry.name)) continue;
        await walk(fullPath);
      } else if (entry.isFile() && SUPPORTED_MANIFEST_FILES.has(entry.name.toLowerCase())) {
        manifestPaths.push(fullPath);
      }
    }
  }

  await walk(repositoryRootDir);

  const allDeps: NormalizedPackageDependency[] = [];
  for (const fullPath of manifestPaths) {
    try {
      const stats = await fs.lstat(fullPath);
      if (stats.isSymbolicLink() || !stats.isFile() || stats.size > maxSingleFileBytes) {
        continue;
      }
      const content = await fs.readFile(fullPath, "utf8");
      const relPath = path.relative(repositoryRootDir, fullPath).replace(/\\/g, "/");
      const fileName = path.posix.basename(relPath);
      allDeps.push(...parseDependencyManifestContent(fileName, relPath, content));
    } catch {
      // Skip malformed individual manifests without aborting scan
    }
  }

  return {
    dependencies: dedupeDeps(allDeps),
    manifestCount: manifestPaths.length,
  };
}
