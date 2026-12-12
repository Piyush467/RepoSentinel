import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import yauzl, { type Entry, type ZipFile } from "yauzl";
import { env } from "../../config/env.js";
import { assertStrictChildWithinBase } from "./storage.service.js";

const UNIX_FILE_TYPE_MASK = 0o170000;
const UNIX_SYMLINK_MODE = 0o120000;
const UNIX_FIFO_MODE = 0o010000;
const UNIX_CHAR_DEVICE_MODE = 0o020000;
const UNIX_BLOCK_DEVICE_MODE = 0o060000;
const UNIX_SOCKET_MODE = 0o140000;

const DISALLOWED_UNIX_MODES = new Set([
  UNIX_SYMLINK_MODE,
  UNIX_FIFO_MODE,
  UNIX_CHAR_DEVICE_MODE,
  UNIX_BLOCK_DEVICE_MODE,
  UNIX_SOCKET_MODE,
]);

export interface ZipExtractionOptions {
  maxFiles?: number;
  maxSingleFileBytes?: number;
  maxTotalExtractedBytes?: number;
  stripTopLevelDir?: boolean;
}

export interface ZipExtractionResult {
  extractedFiles: number;
  extractedBytes: number;
}

export class ArchiveSecurityError extends Error {
  public readonly code: string;

  constructor(message: string, code = "UNSAFE_ARCHIVE") {
    super(message);
    this.name = "ArchiveSecurityError";
    this.code = code;
  }
}

export function normalizeArchiveEntryPath(
  rawFileName: string,
  stripTopLevelDir: boolean,
): { isDirectory: boolean; relativePath: string | null } {
  if (rawFileName.includes("\0")) {
    throw new ArchiveSecurityError("Archive entry contains null byte", "UNSAFE_ARCHIVE_PATH");
  }

  if (
    rawFileName.startsWith("/") ||
    rawFileName.startsWith("\\") ||
    /^[A-Za-z]:/.test(rawFileName)
  ) {
    throw new ArchiveSecurityError(
      `Archive contains disallowed absolute path: ${rawFileName}`,
      "ARCHIVE_ABSOLUTE_PATH",
    );
  }

  const normalized = rawFileName.replace(/\\/g, "/");
  const isDirectory = normalized.endsWith("/");
  const trimmed = isDirectory ? normalized.replace(/\/+$/, "") : normalized;

  if (!trimmed) {
    return { isDirectory: true, relativePath: null };
  }

  const segments = trimmed.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new ArchiveSecurityError(
        `Archive contains disallowed path traversal segment in: ${rawFileName}`,
        "ARCHIVE_PATH_TRAVERSAL",
      );
    }
  }

  if (stripTopLevelDir) {
    if (segments.length === 1) {
      return { isDirectory: true, relativePath: null };
    }
    return {
      isDirectory,
      relativePath: segments.slice(1).join("/"),
    };
  }

  return {
    isDirectory,
    relativePath: segments.join("/"),
  };
}

function assertSafeEntryAttributes(entry: Entry): void {
  if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
    throw new ArchiveSecurityError(
      `Encrypted archive entries are not supported: ${entry.fileName}`,
      "ENCRYPTED_ARCHIVE_UNSUPPORTED",
    );
  }

  const unixMode = (entry.externalFileAttributes >>> 16) & UNIX_FILE_TYPE_MASK;
  if (DISALLOWED_UNIX_MODES.has(unixMode)) {
    throw new ArchiveSecurityError(
      `Archive contains disallowed symbolic link or special file: ${entry.fileName}`,
      "ARCHIVE_SYMLINK_REJECTED",
    );
  }
}

function openZip(archivePath: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      archivePath,
      {
        lazyEntries: true,
        autoClose: true,
        validateEntrySizes: true,
      },
      (err, zipfile) => {
        if (err || !zipfile) {
          reject(
            new ArchiveSecurityError(
              err?.message
                ? `Malformed or unsupported ZIP archive: ${err.message}`
                : "Unable to open ZIP archive",
              "MALFORMED_ARCHIVE",
            ),
          );
          return;
        }
        resolve(zipfile);
      },
    );
  });
}

function openEntryStream(zipfile: ZipFile, entry: Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zipfile.openReadStream(entry, (err, readStream) => {
      if (err || !readStream) {
        reject(
          new ArchiveSecurityError(
            err?.message
              ? `Failed to read archive entry (${entry.fileName}): ${err.message}`
              : `Failed to read archive entry (${entry.fileName})`,
            "UNSUPPORTED_ARCHIVE_ENTRY",
          ),
        );
        return;
      }
      resolve(readStream);
    });
  });
}

export async function extractZipSafely(
  archivePath: string,
  destinationDir: string,
  options: ZipExtractionOptions = {},
): Promise<ZipExtractionResult> {
  const maxFiles = options.maxFiles ?? env.MAX_ARCHIVE_FILE_COUNT;
  const maxSingleFileBytes =
    options.maxSingleFileBytes ?? env.MAX_SINGLE_FILE_SIZE_MB * 1024 * 1024;
  const maxTotalExtractedBytes =
    options.maxTotalExtractedBytes ?? env.MAX_ARCHIVE_EXTRACTED_SIZE_MB * 1024 * 1024;
  const stripTopLevelDir = options.stripTopLevelDir ?? false;

  await fs.mkdir(destinationDir, { recursive: true });
  const zipfile = await openZip(archivePath);

  let extractedFiles = 0;
  let totalExtractedBytes = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        try {
          zipfile.close();
        } catch {
          // Ignore close errors during abort
        }
        reject(error);
      };

      zipfile.on("error", (err) => {
        const msg = err.message.toLowerCase();
        if (msg.includes("invalid relative path")) {
          fail(
            new ArchiveSecurityError(
              `Archive contains disallowed path traversal entry: ${err.message}`,
              "ARCHIVE_PATH_TRAVERSAL",
            ),
          );
          return;
        }
        if (msg.includes("absolute path")) {
          fail(
            new ArchiveSecurityError(
              `Archive contains disallowed absolute path: ${err.message}`,
              "ARCHIVE_ABSOLUTE_PATH",
            ),
          );
          return;
        }
        fail(
          new ArchiveSecurityError(
            `Malformed or corrupted ZIP archive: ${err.message}`,
            "MALFORMED_ARCHIVE",
          ),
        );
      });

      zipfile.on("end", () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      zipfile.on("entry", (entry: Entry) => {
        void (async () => {
          try {
            assertSafeEntryAttributes(entry);

            const { isDirectory, relativePath } = normalizeArchiveEntryPath(
              entry.fileName,
              stripTopLevelDir,
            );

            if (!relativePath) {
              zipfile.readEntry();
              return;
            }

            const destPath = assertStrictChildWithinBase(
              destinationDir,
              path.join(destinationDir, relativePath),
            );

            if (isDirectory) {
              await fs.mkdir(destPath, { recursive: true });
              zipfile.readEntry();
              return;
            }

            extractedFiles += 1;
            if (extractedFiles > maxFiles) {
              throw new ArchiveSecurityError(
                `Archive exceeds maximum allowed file count (${maxFiles})`,
                "ARCHIVE_FILE_COUNT_EXCEEDED",
              );
            }

            if (entry.uncompressedSize > maxSingleFileBytes) {
              throw new ArchiveSecurityError(
                `Archive file '${relativePath}' exceeds single file size limit`,
                "ARCHIVE_SINGLE_FILE_TOO_LARGE",
              );
            }

            if (totalExtractedBytes + entry.uncompressedSize > maxTotalExtractedBytes) {
              throw new ArchiveSecurityError(
                `Archive exceeds maximum extracted size limit (${Math.round(maxTotalExtractedBytes / (1024 * 1024))} MB)`,
                "ARCHIVE_TOTAL_SIZE_EXCEEDED",
              );
            }

            await fs.mkdir(path.dirname(destPath), { recursive: true });

            const readStream = await openEntryStream(zipfile, entry);
            let entryStreamedBytes = 0;

            const byteGuard = new Transform({
              transform(chunk: Buffer, _encoding, callback) {
                entryStreamedBytes += chunk.length;
                totalExtractedBytes += chunk.length;

                if (entryStreamedBytes > maxSingleFileBytes) {
                  callback(
                    new ArchiveSecurityError(
                      `Archive file '${relativePath}' exceeded single file limit while streaming`,
                      "ARCHIVE_SINGLE_FILE_TOO_LARGE",
                    ),
                  );
                  return;
                }

                if (totalExtractedBytes > maxTotalExtractedBytes) {
                  callback(
                    new ArchiveSecurityError(
                      "Archive exceeded maximum extracted size limit while streaming (possible ZIP bomb)",
                      "ARCHIVE_TOTAL_SIZE_EXCEEDED",
                    ),
                  );
                  return;
                }

                callback(null, chunk);
              },
            });

            const writeStream = createWriteStream(destPath, { flags: "wx" });
            await pipeline(readStream, byteGuard, writeStream);

            zipfile.readEntry();
          } catch (entryError) {
            fail(entryError);
          }
        })();
      });

      zipfile.readEntry();
    });

    return {
      extractedFiles,
      extractedBytes: totalExtractedBytes,
    };
  } catch (error) {
    await fs.rm(destinationDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
