import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { LanguageDistribution } from "@reposentinel/shared";
import { env } from "../../config/env.js";
import { classifyFilePath, isIgnoredDirectoryName } from "./ignore-rules.js";

export interface DiscoveredFileRecord {
  relativePath: string;
  name: string;
  extension: string;
  language: string;
  sizeBytes: number;
  sha256Hash: string;
  lineCount: number | null;
  isGenerated: boolean;
  isAnalyzable: boolean;
}

export interface RepositoryDiscoveryResult {
  files: DiscoveredFileRecord[];
  totalFiles: number;
  eligibleFiles: number;
  directoryCount: number;
  repositorySizeBytes: number;
  totalSourceSizeBytes: number;
  languageStats: LanguageDistribution;
}

function isBinaryBuffer(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLength; i++) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

function countLinesSafely(buffer: Buffer): number | null {
  if (isBinaryBuffer(buffer)) {
    return null;
  }

  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const text = decoder.decode(buffer);
    if (text.length === 0) {
      return 0;
    }
    const lines = text.split(/\r\n|\r|\n/);
    return text.endsWith("\n") || text.endsWith("\r") ? lines.length - 1 : lines.length;
  } catch {
    return null;
  }
}

async function computeFileMetadata(
  absolutePath: string,
  sizeBytes: number,
  shouldReadText: boolean,
): Promise<{ sha256Hash: string; lineCount: number | null; readableText: boolean }> {
  if (shouldReadText) {
    const buffer = await fs.readFile(absolutePath);
    const sha256Hash = crypto.createHash("sha256").update(buffer).digest("hex");
    const lineCount = countLinesSafely(buffer);
    return {
      sha256Hash,
      lineCount,
      readableText: lineCount !== null,
    };
  }

  // Stream hash without loading large or non-source files into memory
  const hash = crypto.createHash("sha256");
  const handle = await fs.open(absolutePath, "r");
  try {
    const chunk = Buffer.alloc(64 * 1024);
    let bytesRead = 0;
    let position = 0;
    while (position < sizeBytes) {
      const readResult = await handle.read(chunk, 0, chunk.length, position);
      bytesRead = readResult.bytesRead;
      if (bytesRead === 0) break;
      hash.update(chunk.subarray(0, bytesRead));
      position += bytesRead;
    }
  } finally {
    await handle.close();
  }

  return {
    sha256Hash: hash.digest("hex"),
    lineCount: null,
    readableText: false,
  };
}

export async function discoverRepositoryFiles(
  repositoryRootDir: string,
  options: { maxSingleFileBytes?: number } = {},
): Promise<RepositoryDiscoveryResult> {
  const maxSingleFileBytes =
    options.maxSingleFileBytes ?? env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;

  const files: DiscoveredFileRecord[] = [];
  const languageStats: LanguageDistribution = {};
  let totalFiles = 0;
  let eligibleFiles = 0;
  let directoryCount = 0;
  let repositorySizeBytes = 0;
  let totalSourceSizeBytes = 0;

  async function walk(currentDir: string): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }

      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (isIgnoredDirectoryName(entry.name)) {
          continue;
        }
        directoryCount += 1;
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const stats = await fs.lstat(fullPath);
      if (stats.isSymbolicLink() || !stats.isFile()) {
        continue;
      }

      const relativePath = path.relative(repositoryRootDir, fullPath).split(path.sep).join("/");
      const classification = classifyFilePath(relativePath);

      if (classification.ignored) {
        continue;
      }

      totalFiles += 1;
      repositorySizeBytes += stats.size;

      const isOversized = stats.size > maxSingleFileBytes;
      if (isOversized) {
        continue;
      }

      const shouldAttemptText = classification.isSupportedSource;
      const { sha256Hash, lineCount, readableText } = await computeFileMetadata(
        fullPath,
        stats.size,
        shouldAttemptText,
      );

      if (classification.isSupportedSource && !readableText) {
        // Binary or invalid UTF-8 content masquerading with a source extension
        continue;
      }

      const isAnalyzable =
        classification.isSupportedSource && readableText && !classification.isGenerated;

      files.push({
        relativePath,
        name: entry.name,
        extension: classification.extension,
        language: classification.language,
        sizeBytes: stats.size,
        sha256Hash,
        lineCount,
        isGenerated: classification.isGenerated,
        isAnalyzable,
      });

      if (classification.isSupportedSource && readableText) {
        if (isAnalyzable) {
          eligibleFiles += 1;
        }
        totalSourceSizeBytes += stats.size;
        const existingLang = languageStats[classification.language] ?? {
          fileCount: 0,
          sizeBytes: 0,
        };
        languageStats[classification.language] = {
          fileCount: existingLang.fileCount + 1,
          sizeBytes: existingLang.sizeBytes + stats.size,
        };
      }
    }
  }

  await walk(repositoryRootDir);

  return {
    files,
    totalFiles,
    eligibleFiles,
    directoryCount,
    repositorySizeBytes,
    totalSourceSizeBytes,
    languageStats,
  };
}
