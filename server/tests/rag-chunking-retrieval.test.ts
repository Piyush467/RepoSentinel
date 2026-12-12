import { describe, expect, it } from "vitest";
import {
  buildDeterministicPointUuid,
  extractQueryTerms,
  fuseHybridResultsRrf,
  generateAstAwareChunks,
  isSensitiveFilePath,
  l2NormalizeVector,
  LocalTransformersEmbeddingProvider,
  sanitizeSourceTextForRag,
} from "../src/services/rag/index.js";

describe("RAG Embedding, Chunking, Sensitive Filter & Hybrid RRF Unit Tests", () => {
  it("normalizes vectors to unit length and rejects zero vectors or missing local models without fake fallbacks", async () => {
    const normalized = l2NormalizeVector([3, 4]);
    expect(normalized[0]).toBeCloseTo(0.6, 4);
    expect(normalized[1]).toBeCloseTo(0.8, 4);
    expect(() => l2NormalizeVector([0, 0, 0])).toThrow();

    const missingModelProvider = new LocalTransformersEmbeddingProvider({
      modelName: "nonexistent-org/definitely-missing-model-xyz",
      cacheDir: "/tmp/nonexistent-rag-cache",
      dimensions: 384,
      batchSize: 4,
    });

    await expect(missingModelProvider.embedQuery("hello world")).rejects.toThrow(
      /failed to initialize/i,
    );
    expect(missingModelProvider.getStatus().initialized).toBe(false);
  });

  it("chunks JS/TS/Python AST symbols by priority, splits oversized symbols with overlap, and falls back safely", () => {
    const tsSource = [
      'import { db } from "./db";',
      "",
      "export interface UserRecord {",
      "  id: string;",
      "  email: string;",
      "}",
      "",
      "export function authenticateUser(email: string, password: string) {",
      "  if (!email || !password) return null;",
      "  return db.findUser(email);",
      "}",
      "",
      "export class AuthService {",
      "  verifyToken(token: string) {",
      "    return token.startsWith('tok_');",
      "  }",
      "}",
    ].join("\n");

    const chunks = generateAstAwareChunks({
      repositoryId: "repo-1",
      file: {
        id: "file-1",
        relativePath: "src/auth.ts",
        language: "TypeScript",
        isGenerated: false,
        isAnalyzable: true,
      },
      sanitizedContent: tsSource,
      symbols: [
        {
          id: "s-imp",
          fileId: "file-1",
          name: "./db",
          qualifiedName: "./db",
          kind: "IMPORT",
          parentSymbolName: null,
          exported: false,
          startLine: 1,
          endLine: 1,
        },
        {
          id: "s-iface",
          fileId: "file-1",
          name: "UserRecord",
          qualifiedName: "UserRecord",
          kind: "INTERFACE",
          parentSymbolName: null,
          exported: true,
          startLine: 3,
          endLine: 6,
        },
        {
          id: "s-fn",
          fileId: "file-1",
          name: "authenticateUser",
          qualifiedName: "authenticateUser",
          kind: "FUNCTION",
          parentSymbolName: null,
          exported: true,
          startLine: 8,
          endLine: 11,
        },
        {
          id: "s-cls",
          fileId: "file-1",
          name: "AuthService",
          qualifiedName: "AuthService",
          kind: "CLASS",
          parentSymbolName: null,
          exported: true,
          startLine: 13,
          endLine: 17,
        },
        {
          id: "s-mth",
          fileId: "file-1",
          name: "verifyToken",
          qualifiedName: "AuthService.verifyToken",
          kind: "METHOD",
          parentSymbolName: "AuthService",
          exported: false,
          startLine: 14,
          endLine: 16,
        },
      ],
    });

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    const fnChunk = chunks.find((c) => c.qualifiedName === "authenticateUser");
    expect(fnChunk).toBeDefined();
    expect(fnChunk?.startLine).toBe(8);
    expect(fnChunk?.endLine).toBe(11);
    expect(fnChunk?.chunkText).toContain('import { db } from "./db";');

    const methodChunk = chunks.find((c) => c.qualifiedName === "AuthService.verifyToken");
    expect(methodChunk?.parentSymbolName).toBe("AuthService");

    // Large symbol splitting with small maxChunkChars
    const longBody = Array.from({ length: 30 }, (_, idx) => `  const line${idx} = ${idx};`).join(
      "\n",
    );
    const largeSymbolCode = `function hugeFn() {\n${longBody}\n}`;
    const splitChunks = generateAstAwareChunks({
      repositoryId: "repo-1",
      file: {
        id: "file-large",
        relativePath: "src/huge.ts",
        language: "TypeScript",
        isGenerated: false,
        isAnalyzable: true,
      },
      sanitizedContent: largeSymbolCode,
      symbols: [
        {
          id: "s-huge",
          fileId: "file-large",
          name: "hugeFn",
          qualifiedName: "hugeFn",
          kind: "FUNCTION",
          parentSymbolName: null,
          exported: false,
          startLine: 1,
          endLine: 32,
        },
      ],
      maxChunkChars: 220,
      overlapLines: 2,
    });
    expect(splitChunks.length).toBeGreaterThan(2);
    expect(splitChunks.every((c) => c.symbolId === "s-huge")).toBe(true);
    expect(new Set(splitChunks.map((c) => c.qdrantPointId)).size).toBe(splitChunks.length);

    // Fallback chunking for unsupported languages & exclusion for generated files
    const fallbackChunks = generateAstAwareChunks({
      repositoryId: "repo-1",
      file: {
        id: "file-go",
        relativePath: "cmd/main.go",
        language: "Go",
        isGenerated: false,
        isAnalyzable: true,
      },
      sanitizedContent: "package main\nfunc main() {}\n",
      symbols: [],
    });
    expect(fallbackChunks).toHaveLength(1);
    expect(fallbackChunks[0]?.chunkType).toBe("FILE_SECTION");

    const generatedChunks = generateAstAwareChunks({
      repositoryId: "repo-1",
      file: {
        id: "file-gen",
        relativePath: "dist/bundle.min.js",
        language: "JavaScript",
        isGenerated: true,
        isAnalyzable: false,
      },
      sanitizedContent: "console.log(1);",
      symbols: [],
    });
    expect(generatedChunks).toHaveLength(0);

    expect(buildDeterministicPointUuid("a")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("excludes .env/key files and redacts detected credentials before chunking", () => {
    expect(isSensitiveFilePath(".env").sensitive).toBe(true);
    expect(isSensitiveFilePath(".env.production").sensitive).toBe(true);
    expect(isSensitiveFilePath(".env.example").sensitive).toBe(false);
    expect(isSensitiveFilePath("certs/server.pem").sensitive).toBe(true);

    const fakePat = ["ghp_", "9x8y7z6w5v4u3t2s1r0q9p8o7n6m5l4k3j2i"].join("");
    const sourceWithInlineSecret = [
      `export const token = "${fakePat}";`,
      "export function ping() {",
      "  return 'pong';",
      "}",
    ].join("\n");

    const sanitized = sanitizeSourceTextForRag({
      relativePath: "src/client.ts",
      content: sourceWithInlineSecret,
    });
    expect(sanitized.excluded).toBe(false);
    expect(sanitized.redactedLineCount).toBe(1);
    expect(sanitized.sanitizedContent).not.toContain(fakePat);
    expect(sanitized.sanitizedContent).toContain("[REDACTED_CREDENTIAL_LINE]");

    const pemFile = sanitizeSourceTextForRag({
      relativePath: "src/key.ts",
      content: 'const pk = "-----BEGIN RSA PRIVATE KEY-----";',
    });
    expect(pemFile.excluded).toBe(true);
  });

  it("fuses semantic and lexical rankings with Reciprocal Rank Fusion and filters duplicates/low relevance", () => {
    expect(extractQueryTerms("verifyRefreshToken src/auth.ts")).toEqual(
      expect.arrayContaining(["verifyrefreshtoken", "verify", "refresh", "token", "auth"]),
    );

    const chunkA = {
      id: "c1",
      fileId: "f1",
      relativePath: "src/auth.ts",
      startLine: 10,
      endLine: 25,
      symbolName: "loginUser",
      qualifiedName: "loginUser",
      symbolKind: "FUNCTION" as const,
      language: "TypeScript",
      chunkType: "FUNCTION" as const,
      contentHash: "hash-1",
    };

    const chunkB = {
      id: "c2",
      fileId: "f2",
      relativePath: "src/other.ts",
      startLine: 1,
      endLine: 10,
      symbolName: "helper",
      qualifiedName: "helper",
      symbolKind: "FUNCTION" as const,
      language: "TypeScript",
      chunkType: "FUNCTION" as const,
      contentHash: "hash-2",
    };

    const fused = fuseHybridResultsRrf({
      semanticCandidates: [
        {
          chunkId: "c1",
          hit: {
            qdrantPointId: "p1",
            score: 0.85,
            payload: {
              repositoryId: "r1",
              fileId: "f1",
              symbolId: null,
              relativePath: "src/auth.ts",
              language: "TypeScript",
              symbolName: "loginUser",
              qualifiedName: "loginUser",
              symbolKind: "FUNCTION",
              parentSymbolName: null,
              exported: true,
              chunkType: "FUNCTION",
              startLine: 10,
              endLine: 25,
              contentHash: "hash-1",
              chunkText: "function loginUser() {}",
            },
          },
          chunk: chunkA,
        },
        {
          chunkId: "c2",
          hit: {
            qdrantPointId: "p2",
            score: 0.1, // below minScore 0.25 and has no lexical hit
            payload: {
              repositoryId: "r1",
              fileId: "f2",
              symbolId: null,
              relativePath: "src/other.ts",
              language: "TypeScript",
              symbolName: "helper",
              qualifiedName: "helper",
              symbolKind: "FUNCTION",
              parentSymbolName: null,
              exported: false,
              chunkType: "FUNCTION",
              startLine: 1,
              endLine: 10,
              contentHash: "hash-2",
              chunkText: "function helper() {}",
            },
          },
          chunk: chunkB,
        },
      ],
      lexicalCandidates: [
        {
          chunk: chunkA,
          lexicalScore: 0.9,
          snippet: "function loginUser() {}",
        },
      ],
      topK: 5,
      minScore: 0.25,
    });

    expect(fused).toHaveLength(1);
    expect(fused[0]?.chunkId).toBe("c1");
    expect(fused[0]?.retrievalMethod).toBe("HYBRID");
    expect(fused[0]?.semanticScore).toBe(0.85);
    expect(fused[0]?.lexicalScore).toBe(0.9);
  });
});
