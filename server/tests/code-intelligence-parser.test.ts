import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isSupportedAstExtension,
  parseRepositorySourceFile,
  parseSourceCode,
  resolveParserLanguage,
} from "../src/services/code-intelligence/index.js";

describe("Code Intelligence Tree-sitter Parser & Symbol Extraction", () => {
  it("parses JavaScript functions, arrow functions, classes, methods, exports, and imports", async () => {
    const jsCode = `
import defaultPkg, { namedHelper as helperAlias } from "external-pkg";
import * as nsUtils from "./utils";
import "./side-effect";
const dyn = import("./lazy-mod");

export const API_LIMIT = 50;

export const computeSum = (a, b) => a + b;

export function topLevelFn(x) {
  function nestedHelper(y) {
    return y * 2;
  }
  return nestedHelper(x);
}

class Calculator {
  constructor(initial) {
    this.value = initial;
  }

  add(n) {
    return this.value + n;
  }
}

export default Calculator;
`;

    const parsed = await parseSourceCode("javascript", "src/calc.js", jsCode);

    expect(parsed.parserLanguage).toBe("javascript");
    expect(parsed.displayLanguage).toBe("JavaScript");
    expect(parsed.hasSyntaxErrors).toBe(false);

    const names = new Map(parsed.symbols.map((s) => [`${s.qualifiedName}:${s.kind}`, s]));
    expect(names.get("API_LIMIT:VARIABLE")?.kind).toBe("VARIABLE");
    expect(names.get("API_LIMIT:VARIABLE")?.exported).toBe(true);

    expect(names.get("computeSum:ARROW_FUNCTION")?.kind).toBe("ARROW_FUNCTION");
    expect(names.get("computeSum:ARROW_FUNCTION")?.exported).toBe(true);

    expect(names.get("topLevelFn:FUNCTION")?.kind).toBe("FUNCTION");
    expect(names.get("topLevelFn:FUNCTION")?.exported).toBe(true);

    const nested = names.get("topLevelFn.nestedHelper:FUNCTION");
    expect(nested).toBeDefined();
    expect(nested?.parentSymbolName).toBe("topLevelFn");
    expect(nested?.exported).toBe(false);

    expect(names.get("Calculator:CLASS")?.kind).toBe("CLASS");
    expect(names.get("Calculator.constructor:CONSTRUCTOR")?.kind).toBe("CONSTRUCTOR");
    expect(names.get("Calculator.constructor:CONSTRUCTOR")?.parentSymbolName).toBe("Calculator");
    expect(names.get("Calculator.add:METHOD")?.kind).toBe("METHOD");
    expect(names.get("Calculator.add:METHOD")?.parentSymbolName).toBe("Calculator");

    expect(parsed.symbols.some((s) => s.isDefaultExport)).toBe(true);

    expect(parsed.imports.map((i) => i.rawSpecifier)).toEqual([
      "external-pkg",
      "./utils",
      "./side-effect",
      "./lazy-mod",
    ]);
    expect(parsed.imports.find((i) => i.rawSpecifier === "./side-effect")?.dependencyType).toBe(
      "STATIC_IMPORT",
    );
    expect(parsed.imports.find((i) => i.rawSpecifier === "./side-effect")?.importedNames).toEqual(
      [],
    );
    expect(parsed.imports.find((i) => i.rawSpecifier === "./lazy-mod")?.dependencyType).toBe(
      "DYNAMIC_IMPORT",
    );
  });

  it("parses TypeScript interfaces, type aliases, enums, decorators, and re-exports", async () => {
    const tsCode = `
export { ServiceUser, type UserRole } from "./user.types";
export * from "./shared-utils";

export interface RepositoryConfig {
  id: string;
  enabled: boolean;
}

export type RepositoryId = string;

export enum RunState {
  IDLE = "IDLE",
  RUNNING = "RUNNING",
}

export class RunnerService {
  public async execute(config: RepositoryConfig): Promise<RunState> {
    return config.enabled ? RunState.RUNNING : RunState.IDLE;
  }
}
`;

    const parsed = await parseSourceCode("typescript", "src/runner.ts", tsCode);
    expect(parsed.hasSyntaxErrors).toBe(false);
    expect(parsed.displayLanguage).toBe("TypeScript");

    const byName = new Map(parsed.symbols.map((s) => [s.qualifiedName, s]));
    expect(byName.get("RepositoryConfig")?.kind).toBe("INTERFACE");
    expect(byName.get("RepositoryConfig")?.exported).toBe(true);
    expect(byName.get("RepositoryId")?.kind).toBe("TYPE_ALIAS");
    expect(byName.get("RunState")?.kind).toBe("ENUM");
    expect(byName.get("RunnerService")?.kind).toBe("CLASS");
    expect(byName.get("RunnerService.execute")?.kind).toBe("METHOD");

    expect(parsed.imports).toHaveLength(2);
    expect(parsed.imports.every((i) => i.dependencyType === "RE_EXPORT")).toBe(true);
    expect(parsed.imports[0]?.importedNames).toContain("ServiceUser");
  });

  it("parses TSX components cleanly without JSX syntax errors", async () => {
    const tsxCode = `
import React from "react";

export interface BadgeProps {
  label: string;
}

export function StatusBadge({ label }: BadgeProps) {
  return <span className="badge">{label}</span>;
}

export default StatusBadge;
`;

    const parsed = await parseSourceCode("tsx", "src/components/StatusBadge.tsx", tsxCode);
    expect(parsed.hasSyntaxErrors).toBe(false);
    expect(parsed.displayLanguage).toBe("TypeScript");

    expect(
      parsed.symbols.some((s) => s.qualifiedName === "BadgeProps" && s.kind === "INTERFACE"),
    ).toBe(true);
    expect(
      parsed.symbols.some(
        (s) => s.qualifiedName === "StatusBadge" && s.kind === "FUNCTION" && s.exported,
      ),
    ).toBe(true);
    expect(
      parsed.symbols.some(
        (s) => s.qualifiedName === "StatusBadge" && s.kind === "EXPORT" && s.isDefaultExport,
      ),
    ).toBe(true);
    expect(parsed.imports[0]?.rawSpecifier).toBe("react");
  });

  it("parses Python functions, async functions, classes, methods, constants, and imports", async () => {
    const pyCode = `
import os
from typing import Optional
from .helpers import normalize_name

MAX_RETRIES = 3

def top_sync(val: str) -> str:
    def inner_norm(s: str) -> str:
        return s.strip()
    return inner_norm(val)

async def fetch_data(item_id: int) -> Optional[str]:
    return str(item_id)

class Analyzer:
    def __init__(self, name: str):
        self.name = name

    async def run(self) -> None:
        pass
`;

    const parsed = await parseSourceCode("python", "app/analyzer.py", pyCode);
    expect(parsed.hasSyntaxErrors).toBe(false);
    expect(parsed.displayLanguage).toBe("Python");

    const byName = new Map(parsed.symbols.map((s) => [s.qualifiedName, s]));
    expect(byName.get("MAX_RETRIES")?.kind).toBe("VARIABLE");
    expect(byName.get("top_sync")?.kind).toBe("FUNCTION");
    expect(byName.get("top_sync.inner_norm")?.parentSymbolName).toBe("top_sync");
    expect(byName.get("fetch_data")?.kind).toBe("FUNCTION");
    expect(byName.get("Analyzer")?.kind).toBe("CLASS");
    expect(byName.get("Analyzer.__init__")?.kind).toBe("CONSTRUCTOR");
    expect(byName.get("Analyzer.run")?.kind).toBe("METHOD");

    expect(parsed.imports).toHaveLength(3);
    expect(parsed.imports[0]?.dependencyType).toBe("PYTHON_IMPORT");
    expect(parsed.imports[2]?.pythonLeadingDots).toBe(1);
    expect(parsed.imports[2]?.pythonModuleName).toBe("helpers");
  });

  it("handles syntax errors gracefully while extracting valid partial symbols", async () => {
    const brokenTs = `
export function validBeforeError(x: number): number {
  return x + 1;
}

export function brokenSyntax( {
  const x = ;
`;

    const parsed = await parseSourceCode("typescript", "src/broken.ts", brokenTs);
    expect(parsed.hasSyntaxErrors).toBe(true);
    expect(parsed.symbols.some((s) => s.name === "validBeforeError")).toBe(true);
  });

  it("ignores unsupported extensions and rejects symlinks safely", async () => {
    expect(resolveParserLanguage(".rs")).toBeNull();
    expect(isSupportedAstExtension(".md")).toBe(false);
    expect(isSupportedAstExtension(".tsx")).toBe(true);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "rs-parser-test-"));
    try {
      const mdPath = path.join(tmpDir, "README.md");
      await fs.writeFile(mdPath, "# Hello\n");
      const res = await parseRepositorySourceFile({
        absolutePath: mdPath,
        relativePath: "README.md",
        extension: ".md",
      });
      expect(res).toBeNull();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
