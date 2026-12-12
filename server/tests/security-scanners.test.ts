import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createConfiguredParser } from "../src/services/code-intelligence/parser/tree-sitter-loader.js";
import {
  analyzeSourceCodeQualitySync,
  clearOsvCache,
  computeMaintainabilityIndicator,
  detectDuplicateCodeCandidates,
  parseCargoLock,
  parseGoSum,
  parsePackageLockJson,
  parsePnpmLockYaml,
  parsePoetryLock,
  parseRequirementsTxt,
  parseSemgrepJsonOutput,
  parseYarnLock,
  runOsvDependencyScanner,
  runSemgrepScanner,
  scanTextContentForSecrets,
} from "../src/services/security-analysis/index.js";

describe("Security Analysis Engines (Secrets, Semgrep, OSV, Lockfiles, Quality)", () => {
  beforeEach(() => {
    clearOsvCache();
  });

  it("detects high-confidence and suspected secrets while masking raw values and skipping placeholders", () => {
    const awsKey = ["AKIA", "ZZZZYYYY12345678"].join("");
    const ghPat = ["ghp_", "9x8y7z6w5v4u3t2s1r0q9p8o7n6m5l4k3j2i"].join("");
    const dbPass = "Pr0d$ecret!Pass99";
    const apiSecret = "live_tok_98a7b6c5d4e3f2a1b0c9d8e7";

    const fakeJwtHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    );
    const fakeJwtBody = Buffer.from(JSON.stringify({ sub: "u1" })).toString("base64url");
    const fakeJwt = `${fakeJwtHeader}.${fakeJwtBody}.sigvalue1234567890`;

    const sampleCode = `
const awsId = "${awsKey}";
const githubToken = "${ghPat}";
const pemHeader = "-----BEGIN PRIVATE" + " KEY-----"; // dynamic concat ignored
// PEM literal below:
const pem = "-----BEGIN RSA PRIVATE KEY-----";
const dbUrl = "postgresql://admin:${dbPass}@db.internal:5432/prod";
const jwt = "${fakeJwt}";
const signingSecret = "${apiSecret}";

// False positives below must NOT be flagged:
const placeholderKey = "AKIAEXAMPLE123456789";
const templateSecret = "${"${process.env.API_SECRET}"}";
const envPwd = process.env.DB_PASSWORD;
const bcryptHash = "$2b$12$abcdefghijklmnopqrstuvwxyz123456789012345678901234";
const devPwd = "postgresql://reposentinel:reposentinel_dev_password@localhost:5432/reposentinel";
`;

    const findings = scanTextContentForSecrets("src/config.ts", sampleCode);
    const ruleIds = findings.map((f) => f.ruleId);

    expect(ruleIds).toContain("secret.aws-access-key-id");
    expect(ruleIds).toContain("secret.github-pat" in {} ? "" : "secret.github-token");
    expect(ruleIds).toContain("secret.private-key-header");
    expect(ruleIds).toContain("secret.db-connection-string-credentials");
    expect(ruleIds).toContain("secret.jwt-token-literal");
    expect(ruleIds).toContain("secret.generic-api-key-assignment");

    // Ensure false positives were ignored
    const serialized = JSON.stringify(findings);
    expect(serialized).not.toContain("AKIAEXAMPLE123456789");
    expect(serialized).not.toContain("reposentinel_dev_password");

    // Ensure zero raw secret values leak into serialized findings or masked evidence
    expect(serialized).not.toContain(awsKey);
    expect(serialized).not.toContain(ghPat);
    expect(serialized).not.toContain(dbPass);
    expect(serialized).not.toContain(apiSecret);
    expect(serialized).not.toContain("sigvalue1234567890");
    expect(findings.every((f) => f.maskedEvidence !== null)).toBe(true);
  });

  it("parses Semgrep JSON safely and handles missing binaries or timeouts cleanly", async () => {
    const repoRoot = "/tmp/fake-repo-root";
    const sampleSemgrepOut = JSON.stringify({
      results: [
        {
          check_id: "reposentinel.js.code-injection.eval",
          path: path.join(repoRoot, "src/vuln.ts"),
          start: { line: 12, col: 3 },
          end: { line: 12, col: 18 },
          extra: {
            message: "Avoid eval()",
            severity: "ERROR",
            lines: "eval(userInput);",
            metadata: { confidence: "HIGH", remediation: "Use JSON.parse" },
          },
        },
        {
          // Path escape outside repo root must be rejected
          check_id: "reposentinel.js.code-injection.eval",
          path: "/etc/passwd",
          start: { line: 1, col: 1 },
          extra: { message: "Outside path", severity: "ERROR" },
        },
      ],
      errors: [],
    });

    const parsed = parseSemgrepJsonOutput(sampleSemgrepOut, repoRoot);
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.findings[0]?.relativePath).toBe("src/vuln.ts");
    expect(parsed.findings[0]?.severity).toBe("HIGH");
    expect(parsed.findings[0]?.confidence).toBe("HIGH");

    // Missing Semgrep binary -> SKIPPED_UNAVAILABLE
    const enoentErr = Object.assign(new Error("spawn semgrep ENOENT"), { code: "ENOENT" });
    const missingRes = await runSemgrepScanner({
      repositoryRootDir: repoRoot,
      execFileImpl: async () => {
        throw enoentErr;
      },
    });
    expect(missingRes.status).toBe("SKIPPED_UNAVAILABLE");

    // Timeout during Semgrep scan -> FAILED (not 0 findings)
    let callIdx = 0;
    const timeoutRes = await runSemgrepScanner({
      repositoryRootDir: repoRoot,
      timeoutMs: 1000,
      execFileImpl: async () => {
        callIdx += 1;
        if (callIdx === 1) return { stdout: "1.90.0", stderr: "" };
        const tErr = Object.assign(new Error("Timed out"), { killed: true, code: "ETIMEDOUT" });
        throw tErr;
      },
    });
    expect(timeoutRes.status).toBe("FAILED");
    expect(timeoutRes.errorMessage).toContain("timed out");
  });

  it("parses all 7 dependency lockfile formats deterministically", () => {
    const pkgLock = parsePackageLockJson(
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { name: "app" },
          "node_modules/lodash": { version: "4.17.20" },
          "node_modules/@scope/pkg": { version: "2.1.0" },
        },
      }),
      "package-lock.json",
    );
    expect(pkgLock.map((d) => `${d.ecosystem}:${d.name}@${d.version}`)).toEqual([
      "npm:lodash@4.17.20",
      "npm:@scope/pkg@2.1.0",
    ]);

    const pnpmLock = parsePnpmLockYaml(
      `lockfileVersion: '9.0'\npackages:\n  lodash@4.17.21:\n    resolution: {integrity: sha512-x}\n  '@babel/core@7.24.0':\n    resolution: {integrity: sha512-y}\n`,
      "pnpm-lock.yaml",
    );
    expect(pnpmLock.map((d) => `${d.name}@${d.version}`)).toEqual([
      "lodash@4.17.21",
      "@babel/core@7.24.0",
    ]);

    const yarnLock = parseYarnLock(
      `"lodash@^4.17.20":\n  version "4.17.20"\n\n"@types/node@^22.0.0":\n  version: 22.15.0\n`,
      "yarn.lock",
    );
    expect(yarnLock.map((d) => `${d.name}@${d.version}`)).toEqual([
      "lodash@4.17.20",
      "@types/node@22.15.0",
    ]);

    const reqs = parseRequirementsTxt(
      `# comment\nDjango==4.2.1\nrequests[security]==2.31.0; python_version >= "3.8"\n-r extra.txt\n`,
      "requirements.txt",
    );
    expect(reqs.map((d) => `${d.ecosystem}:${d.name}@${d.version}`)).toEqual([
      "PyPI:django@4.2.1",
      "PyPI:requests@2.31.0",
    ]);

    const poetry = parsePoetryLock(
      `[[package]]\nname = "urllib3"\nversion = "1.26.15"\n`,
      "poetry.lock",
    );
    expect(poetry[0]).toMatchObject({ ecosystem: "PyPI", name: "urllib3", version: "1.26.15" });

    const cargo = parseCargoLock(
      `[[package]]\nname = "openssl"\nversion = "0.10.55"\n`,
      "Cargo.lock",
    );
    expect(cargo[0]).toMatchObject({
      ecosystem: "crates.io",
      name: "openssl",
      version: "0.10.55",
    });

    const goSum = parseGoSum(
      `golang.org/x/crypto v0.14.0 h1:abc=\ngolang.org/x/crypto v0.14.0/go.mod h1:def=\n`,
      "go.sum",
    );
    expect(goSum).toHaveLength(1);
    expect(goSum[0]).toMatchObject({
      ecosystem: "Go",
      name: "golang.org/x/crypto",
      version: "v0.14.0",
    });
  });

  it("queries OSV batch API, hydrates advisories, caches lookups, and handles rate limits/timeouts", async () => {
    const deps = [
      {
        ecosystem: "npm" as const,
        name: "lodash",
        version: "4.17.20",
        manifestPath: "package-lock.json",
        startLine: 1,
      },
    ];

    let requestCount = 0;
    const mockFetch = async (url: string) => {
      requestCount += 1;
      if (url.endsWith("/querybatch")) {
        return new Response(
          JSON.stringify({
            results: [{ vulns: [{ id: "GHSA-35jh-r3h4-6jhm" }] }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/vulns/GHSA-35jh-r3h4-6jhm")) {
        return new Response(
          JSON.stringify({
            id: "GHSA-35jh-r3h4-6jhm",
            aliases: ["CVE-2021-23337"],
            summary: "Command injection in lodash",
            database_specific: { severity: "HIGH" },
            affected: [
              {
                package: { name: "lodash", ecosystem: "npm" },
                ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }],
              },
            ],
            references: [
              { type: "ADVISORY", url: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const firstRun = await runOsvDependencyScanner({ dependencies: deps, fetchImpl: mockFetch });
    expect(firstRun.status).toBe("COMPLETED");
    expect(firstRun.findings).toHaveLength(1);
    expect(firstRun.findings[0]?.ruleId).toBe("GHSA-35jh-r3h4-6jhm");
    expect(firstRun.findings[0]?.severity).toBe("HIGH");
    expect(firstRun.findings[0]?.metadata?.fixedVersion).toBe("4.17.21");
    expect(requestCount).toBe(2);

    // Cached lookup should avoid calling fetch again
    const cachedRun = await runOsvDependencyScanner({ dependencies: deps, fetchImpl: mockFetch });
    expect(cachedRun.status).toBe("COMPLETED");
    expect(cachedRun.findings).toHaveLength(1);
    expect(requestCount).toBe(2);

    // Rate limit 429 must fail cleanly rather than returning 0 findings
    clearOsvCache();
    const rateLimited = await runOsvDependencyScanner({
      dependencies: deps,
      useCache: false,
      fetchImpl: async () => new Response("rate limited", { status: 429 }),
    });
    expect(rateLimited.status).toBe("FAILED");
    expect(rateLimited.errorMessage).toContain("429");
  });

  it("computes AST complexity, nesting, parameter counts, unsupported-language safety, and normalized duplicates", async () => {
    const complexTs = `
export function ultraComplex(a: number, b: number, c: number, d: number, e: number, f: number) {
  if (a > 0 && b > 0) {
    for (let i = 0; i < c; i++) {
      if (d > 0) {
        if (e > 0) {
          if (f > 0) {
            return i || d ? a + b : c;
          }
        }
      }
    }
  }
  if (a < 0) {
    return 1;
  } else if (b < 0) {
    return 2;
  } else if (c < 0) {
    return 3;
  }
  switch (a) {
    case 1:
      return 10;
    case 2:
      return 20;
    default:
      return 0;
  }
}
`;

    const parser = await createConfiguredParser("typescript");
    const tree = parser.parse(complexTs);
    try {
      const result = analyzeSourceCodeQualitySync({
        file: {
          id: "file-complex",
          relativePath: "src/complex.ts",
          extension: ".ts",
          language: "TypeScript",
          lineCount: 28,
        },
        rootNode: tree.rootNode,
        parserLanguage: "typescript",
        actualLineCount: 28,
      });

      expect(result.metric.functionCount).toBe(1);
      expect(result.metric.maxParameterCount).toBe(6);
      expect(result.metric.maxNestingDepth).toBe(5);
      expect(result.metric.maxCyclomaticComplexity).toBeGreaterThan(10);
      expect(result.metric.maintainabilityIndex).not.toBeNull();
      expect(result.findings.map((f) => f.ruleId)).toContain("quality.high-cyclomatic-complexity");
      expect(result.findings.map((f) => f.ruleId)).toContain("quality.deep-nesting");
      expect(result.findings.map((f) => f.ruleId)).toContain("quality.long-parameter-list");
    } finally {
      tree.delete();
      parser.delete();
    }

    // Unsupported language produces text-only line metrics without inventing AST scores
    const unsupported = analyzeSourceCodeQualitySync({
      file: {
        id: "file-rs",
        relativePath: "src/main.rs",
        extension: ".rs",
        language: "Rust",
        lineCount: 45,
      },
      rootNode: null,
      parserLanguage: null,
      actualLineCount: 45,
    });
    expect(unsupported.metric.maintainabilityIndex).toBeNull();
    expect(unsupported.metric.functionCount).toBe(0);

    expect(
      computeMaintainabilityIndicator({
        avgCyclomaticComplexity: 1,
        maxFunctionLength: 10,
        maxNestingDepth: 1,
        fileLineCount: 20,
      }),
    ).toBeGreaterThan(90);

    // Normalized duplicate detection catches renamed variable clones across files
    const cloneA = `
export function processOrder(orderItems: number[], taxRate: number) {
  let subtotal = 0;
  for (let idx = 0; idx < orderItems.length; idx++) {
    const price = orderItems[idx];
    if (price > 0) {
      subtotal += price * (1 + taxRate);
    }
  }
  return subtotal > 100 ? subtotal - 10 : subtotal;
}
`;
    const cloneB = `
export function computeInvoice(lineTotals: number[], vatRate: number) {
  let totalAmount = 0;
  for (let i = 0; i < lineTotals.length; i++) {
    const unitCost = lineTotals[i];
    if (unitCost > 0) {
      totalAmount += unitCost * (1 + vatRate);
    }
  }
  return totalAmount > 100 ? totalAmount - 10 : totalAmount;
}
`;
    const duplicates = detectDuplicateCodeCandidates([
      { relativePath: "src/orders.ts", content: cloneA },
      { relativePath: "src/invoices.ts", content: cloneB },
    ]);
    expect(duplicates.length).toBeGreaterThanOrEqual(1);
    expect(duplicates[0]?.fileA).toBe("src/orders.ts");
    expect(duplicates[0]?.fileB).toBe("src/invoices.ts");
  });
});
