import { describe, expect, it } from "vitest";
import {
  analyzeDependencyGraph,
  computeFileImpactFromGraph,
  detectStronglyConnectedCycles,
  parseTsConfigContent,
  resolveRepositoryImports,
  type IndexedRepoFile,
} from "../src/services/code-intelligence/index.js";
import type { ExtractedImportDraft } from "../src/services/code-intelligence/types.js";

describe("Code Intelligence Dependency Resolver & Graph Engine", () => {
  it("parses JSONC tsconfig comments/trailing commas and resolves aliases, relative paths, index files, and Python imports", () => {
    const tsConfig = parseTsConfigContent(`{
      // JSONC comment
      "compilerOptions": {
        "baseUrl": ".",
        "paths": {
          "@/*": ["src/*"],
        },
      }
    }`);

    expect(tsConfig).not.toBeNull();
    expect(tsConfig?.baseUrl).toBe(".");
    expect(tsConfig?.paths[0]?.pattern).toBe("@/*");

    const files: IndexedRepoFile[] = [
      { id: "f1", relativePath: "src/index.ts", language: "TypeScript" },
      { id: "f2", relativePath: "src/utils/index.ts", language: "TypeScript" },
      { id: "f3", relativePath: "src/lib/format.ts", language: "TypeScript" },
      { id: "f4", relativePath: "py_app/__init__.py", language: "Python" },
      { id: "f5", relativePath: "py_app/core/service.py", language: "Python" },
      { id: "f6", relativePath: "py_app/core/helpers.py", language: "Python" },
      { id: "f7", relativePath: "py_app/models/__init__.py", language: "Python" },
    ];

    const imports: ExtractedImportDraft[] = [
      // Relative directory -> index.ts
      {
        sourcePath: "src/index.ts",
        rawSpecifier: "./utils",
        importedNames: ["utilFn"],
        dependencyType: "STATIC_IMPORT",
        startLine: 1,
        startColumn: 1,
        isSupportedPattern: true,
      },
      // TS ESM .js specifier mapped to .ts file
      {
        sourcePath: "src/index.ts",
        rawSpecifier: "./lib/format.js",
        importedNames: ["formatDate"],
        dependencyType: "STATIC_IMPORT",
        startLine: 2,
        startColumn: 1,
        isSupportedPattern: true,
      },
      // tsconfig @/* alias
      {
        sourcePath: "src/utils/index.ts",
        rawSpecifier: "@/lib/format",
        importedNames: ["formatDate"],
        dependencyType: "STATIC_IMPORT",
        startLine: 1,
        startColumn: 1,
        isSupportedPattern: true,
      },
      // External npm package
      {
        sourcePath: "src/index.ts",
        rawSpecifier: "zod",
        importedNames: ["z"],
        dependencyType: "STATIC_IMPORT",
        startLine: 3,
        startColumn: 1,
        isSupportedPattern: true,
      },
      // Missing local relative file
      {
        sourcePath: "src/index.ts",
        rawSpecifier: "./missing-file",
        importedNames: [],
        dependencyType: "STATIC_IMPORT",
        startLine: 4,
        startColumn: 1,
        isSupportedPattern: true,
      },
      // Unsupported dynamic pattern
      {
        sourcePath: "src/index.ts",
        rawSpecifier: "<dynamic>",
        importedNames: [],
        dependencyType: "DYNAMIC_IMPORT",
        startLine: 5,
        startColumn: 1,
        isSupportedPattern: false,
      },
      // Python relative import (.helpers from py_app/core/service.py)
      {
        sourcePath: "py_app/core/service.py",
        rawSpecifier: ".helpers",
        importedNames: ["clean"],
        dependencyType: "PYTHON_FROM_IMPORT",
        startLine: 1,
        startColumn: 1,
        isSupportedPattern: true,
        pythonLeadingDots: 1,
        pythonModuleName: "helpers",
      },
      // Python parent relative package import (..models from py_app/core/service.py)
      {
        sourcePath: "py_app/core/service.py",
        rawSpecifier: "..models",
        importedNames: ["User"],
        dependencyType: "PYTHON_FROM_IMPORT",
        startLine: 2,
        startColumn: 1,
        isSupportedPattern: true,
        pythonLeadingDots: 2,
        pythonModuleName: "models",
      },
      // Python absolute internal import
      {
        sourcePath: "py_app/core/service.py",
        rawSpecifier: "py_app.core.helpers",
        importedNames: ["py_app"],
        dependencyType: "PYTHON_IMPORT",
        startLine: 3,
        startColumn: 1,
        isSupportedPattern: true,
        pythonLeadingDots: 0,
        pythonModuleName: "py_app.core.helpers",
      },
      // Python external stdlib import
      {
        sourcePath: "py_app/core/service.py",
        rawSpecifier: "json",
        importedNames: ["json"],
        dependencyType: "PYTHON_IMPORT",
        startLine: 4,
        startColumn: 1,
        isSupportedPattern: true,
        pythonLeadingDots: 0,
        pythonModuleName: "json",
      },
    ];

    const resolved = resolveRepositoryImports({
      files,
      extractedImports: imports,
      tsConfig,
    });

    expect(resolved).toHaveLength(10);
    expect(resolved[0]?.resolutionStatus).toBe("INTERNAL_RESOLVED");
    expect(resolved[0]?.targetPath).toBe("src/utils/index.ts");

    expect(resolved[1]?.resolutionStatus).toBe("INTERNAL_RESOLVED");
    expect(resolved[1]?.targetPath).toBe("src/lib/format.ts");

    expect(resolved[2]?.resolutionStatus).toBe("INTERNAL_RESOLVED");
    expect(resolved[2]?.targetPath).toBe("src/lib/format.ts");

    expect(resolved[3]?.resolutionStatus).toBe("EXTERNAL_PACKAGE");
    expect(resolved[3]?.targetFileId).toBeNull();

    expect(resolved[4]?.resolutionStatus).toBe("UNRESOLVED");
    expect(resolved[4]?.targetFileId).toBeNull();

    expect(resolved[5]?.resolutionStatus).toBe("UNSUPPORTED");
    expect(resolved[6]?.targetPath).toBe("py_app/core/helpers.py");
    expect(resolved[7]?.targetPath).toBe("py_app/models/__init__.py");
    expect(resolved[8]?.targetPath).toBe("py_app/core/helpers.py");
    expect(resolved[9]?.resolutionStatus).toBe("EXTERNAL_PACKAGE");
  });

  it("detects multi-node cycles and self-loops via Tarjan SCC and computes impact traversal", () => {
    const adjacency = new Map<string, Set<string>>([
      ["a", new Set(["b"])],
      ["b", new Set(["c"])],
      ["c", new Set(["a"])],
      ["d", new Set(["d"])], // self-loop
      ["entry", new Set(["a"])],
      ["leaf", new Set()],
    ]);

    const cycles = detectStronglyConnectedCycles(["a", "b", "c", "d", "entry", "leaf"], adjacency);

    expect(cycles).toHaveLength(2);
    const threeNodeCycle = cycles.find((c) => c.length === 3);
    const selfLoop = cycles.find((c) => c.length === 1);
    expect(new Set(threeNodeCycle)).toEqual(new Set(["a", "b", "c"]));
    expect(selfLoop).toEqual(["d"]);

    const modules = [
      { fileId: "entry", relativePath: "src/entry.ts", language: "TypeScript", symbolCount: 1 },
      { fileId: "mid", relativePath: "src/mid.ts", language: "TypeScript", symbolCount: 2 },
      { fileId: "core", relativePath: "src/core.ts", language: "TypeScript", symbolCount: 3 },
      { fileId: "orphan", relativePath: "src/orphan.ts", language: "TypeScript", symbolCount: 0 },
    ];
    const edges = [
      {
        id: "e1",
        sourceFileId: "entry",
        targetFileId: "mid",
        sourcePath: "src/entry.ts",
        targetPath: "src/mid.ts",
        rawSpecifier: "./mid",
        importedNames: ["midFn"],
        dependencyType: "STATIC_IMPORT" as const,
      },
      {
        id: "e2",
        sourceFileId: "mid",
        targetFileId: "core",
        sourcePath: "src/mid.ts",
        targetPath: "src/core.ts",
        rawSpecifier: "./core",
        importedNames: ["coreFn"],
        dependencyType: "STATIC_IMPORT" as const,
      },
      // Cycle between mid <-> core
      {
        id: "e3",
        sourceFileId: "core",
        targetFileId: "mid",
        sourcePath: "src/core.ts",
        targetPath: "src/mid.ts",
        rawSpecifier: "./mid",
        importedNames: ["midHelper"],
        dependencyType: "STATIC_IMPORT" as const,
      },
    ];

    const analysis = analyzeDependencyGraph(modules, edges);
    expect(analysis.totalModules).toBe(4);
    expect(analysis.internalEdgeCount).toBe(3);
    expect(analysis.orphanFileCount).toBe(1);
    expect(analysis.cycleCount).toBe(1);
    expect(analysis.cycles[0]?.files.map((f) => f.relativePath)).toEqual([
      "src/core.ts",
      "src/mid.ts",
    ]);
    expect(analysis.topIncomingFiles[0]?.relativePath).toBe("src/mid.ts");
    expect(analysis.topIncomingFiles[0]?.incomingCount).toBe(2);

    const impactOnCore = computeFileImpactFromGraph(modules, edges, "core");
    expect(impactOnCore.directDependents.map((n) => n.relativePath)).toEqual(["src/mid.ts"]);
    expect(impactOnCore.transitiveDependents).toEqual([
      expect.objectContaining({ relativePath: "src/mid.ts", depth: 1 }),
      expect.objectContaining({ relativePath: "src/entry.ts", depth: 2 }),
    ]);
  });
});
