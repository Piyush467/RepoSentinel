import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ArchiveSecurityError,
  discoverRepositoryFiles,
  extractZipSafely,
} from "../src/services/repository-ingestion/index.js";
import { buildTestZipBuffer } from "./helpers/zip-builder.js";

describe("Archive Security & Repository File Discovery", () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "rs-archive-test-"));
  });

  afterEach(async () => {
    await fs.rm(workDir, { recursive: true, force: true });
  });

  it("rejects ZIP Slip path traversal entries and leaves destination clean", async () => {
    const zipPath = path.join(workDir, "traversal.zip");
    const destDir = path.join(workDir, "dest");
    const buffer = buildTestZipBuffer([{ name: "../../escaped.txt", content: "malicious" }]);
    await fs.writeFile(zipPath, buffer);

    await expect(extractZipSafely(zipPath, destDir)).rejects.toMatchObject({
      name: "ArchiveSecurityError",
      code: "ARCHIVE_PATH_TRAVERSAL",
    });

    await expect(fs.stat(path.join(workDir, "escaped.txt"))).rejects.toThrow();
    await expect(fs.stat(destDir)).rejects.toThrow();
  });

  it("rejects absolute path entries inside ZIP archives", async () => {
    const zipPath = path.join(workDir, "abs.zip");
    const destDir = path.join(workDir, "dest");
    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([{ name: "/etc/passwd", content: "root:x:0:0" }]),
    );

    await expect(extractZipSafely(zipPath, destDir)).rejects.toMatchObject({
      code: "ARCHIVE_ABSOLUTE_PATH",
    });
  });

  it("rejects Unix symlink entries inside ZIP archives", async () => {
    const zipPath = path.join(workDir, "symlink.zip");
    const destDir = path.join(workDir, "dest");
    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([
        {
          name: "secret-link",
          content: "/etc/passwd",
          externalFileAttributes: 0o120777 << 16,
        },
      ]),
    );

    await expect(extractZipSafely(zipPath, destDir)).rejects.toMatchObject({
      code: "ARCHIVE_SYMLINK_REJECTED",
    });
  });

  it("enforces maximum extracted file count limit", async () => {
    const zipPath = path.join(workDir, "many.zip");
    const destDir = path.join(workDir, "dest");
    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([
        { name: "a.ts", content: "export const a = 1;" },
        { name: "b.ts", content: "export const b = 2;" },
        { name: "c.ts", content: "export const c = 3;" },
      ]),
    );

    await expect(extractZipSafely(zipPath, destDir, { maxFiles: 2 })).rejects.toMatchObject({
      code: "ARCHIVE_FILE_COUNT_EXCEEDED",
    });
  });

  it("enforces single file size limit", async () => {
    const zipPath = path.join(workDir, "big-file.zip");
    const destDir = path.join(workDir, "dest");
    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([{ name: "large.ts", content: "x".repeat(2048) }]),
    );

    await expect(
      extractZipSafely(zipPath, destDir, { maxSingleFileBytes: 1024 }),
    ).rejects.toMatchObject({
      code: "ARCHIVE_SINGLE_FILE_TOO_LARGE",
    });
  });

  it("enforces total extracted byte limit and blocks compressed ZIP bombs", async () => {
    const zipPath = path.join(workDir, "bomb.zip");
    const destDir = path.join(workDir, "dest");
    const compressiblePayload = Buffer.alloc(64 * 1024, "A");
    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([{ name: "bomb.txt", content: compressiblePayload, compress: true }]),
    );

    await expect(
      extractZipSafely(zipPath, destDir, { maxTotalExtractedBytes: 16 * 1024 }),
    ).rejects.toBeInstanceOf(ArchiveSecurityError);
  });

  it("handles malformed/corrupted ZIP files cleanly", async () => {
    const zipPath = path.join(workDir, "corrupt.zip");
    const destDir = path.join(workDir, "dest");
    await fs.writeFile(zipPath, Buffer.from("PK\x03\x04not-a-valid-zip-file"));

    await expect(extractZipSafely(zipPath, destDir)).rejects.toMatchObject({
      code: "MALFORMED_ARCHIVE",
    });
  });

  it("extracts valid archives, classifies languages, ignores binaries/lockfiles/node_modules, and computes hashes", async () => {
    const zipPath = path.join(workDir, "valid-repo.zip");
    const destDir = path.join(workDir, "dest");

    const tsContent = "export function greet(): string {\n  return 'hello';\n}\n";
    const expectedTsHash = crypto.createHash("sha256").update(tsContent).digest("hex");

    await fs.writeFile(
      zipPath,
      buildTestZipBuffer([
        { name: "src/index.ts", content: tsContent },
        { name: "app/main.py", content: "def main():\n    print('hi')\n" },
        { name: "cmd/server.go", content: "package main\nfunc main() {}\n" },
        { name: "README.md", content: "# Sample\n" },
        { name: "dist/bundle.min.js", content: "console.log(1);" },
        { name: "node_modules/pkg/index.js", content: "module.exports = {};" },
        { name: ".git/HEAD", content: "ref: refs/heads/main\n" },
        { name: "package-lock.json", content: "{}" },
        { name: "assets/logo.png", content: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]) },
        { name: "src/fake-binary.ts", content: Buffer.from([0x61, 0x62, 0x00, 0x63]) },
      ]),
    );

    const extracted = await extractZipSafely(zipPath, destDir);
    expect(extracted.extractedFiles).toBe(10);

    const discovery = await discoverRepositoryFiles(destDir);
    const relativePaths = discovery.files.map((f) => f.relativePath);

    expect(relativePaths).toEqual(["app/main.py", "cmd/server.go", "README.md", "src/index.ts"]);
    expect(discovery.totalFiles).toBe(5); // includes fake-binary.ts before UTF-8/binary check
    expect(discovery.eligibleFiles).toBe(4);
    expect(discovery.directoryCount).toBe(4); // app, assets, cmd, src (excludes dist, node_modules, .git)
    expect(discovery.languageStats).toMatchObject({
      TypeScript: { fileCount: 1 },
      Python: { fileCount: 1 },
      Go: { fileCount: 1 },
      Markdown: { fileCount: 1 },
    });

    const tsFile = discovery.files.find((f) => f.relativePath === "src/index.ts");
    expect(tsFile).toMatchObject({
      language: "TypeScript",
      extension: ".ts",
      lineCount: 3,
      sha256Hash: expectedTsHash,
      isGenerated: false,
      isAnalyzable: true,
    });
  });
});
