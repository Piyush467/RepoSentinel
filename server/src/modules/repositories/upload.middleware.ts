import crypto from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { getTempUploadsRoot } from "../../services/repository-ingestion/index.js";
import { AppError } from "../../utils/app-error.js";

const ALLOWED_ZIP_MIME_TYPES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
  "multipart/x-zip",
]);

const storage = multer.diskStorage({
  destination(_req, _file, callback) {
    const tempDir = getTempUploadsRoot();
    fs.mkdirSync(tempDir, { recursive: true });
    callback(null, tempDir);
  },
  filename(_req, _file, callback) {
    callback(null, `upload-${crypto.randomUUID()}.zip`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    files: 1,
    fields: 10,
  },
  fileFilter(_req, file, callback) {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeAllowed = ALLOWED_ZIP_MIME_TYPES.has(file.mimetype.toLowerCase());
    if (ext !== ".zip" && !mimeAllowed) {
      callback(
        new AppError({
          message: "Only .zip repository archives are supported",
          statusCode: 400,
          code: "INVALID_ARCHIVE_TYPE",
        }),
      );
      return;
    }
    callback(null, true);
  },
});

export function uploadSingleZipMiddleware(req: Request, res: Response, next: NextFunction): void {
  const handler = upload.single("archive");

  handler(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        next(
          new AppError({
            message: `Uploaded archive exceeds maximum allowed size (${env.MAX_UPLOAD_SIZE_MB} MB)`,
            statusCode: 413,
            code: "ARCHIVE_TOO_LARGE",
          }),
        );
        return;
      }

      next(
        new AppError({
          message: `Invalid archive upload: ${err.message}`,
          statusCode: 400,
          code: "INVALID_UPLOAD",
        }),
      );
      return;
    }

    next(err);
  });
}

export async function assertZipMagicBytes(filePath: string): Promise<void> {
  const handle = await fsPromises.open(filePath, "r");
  try {
    const header = Buffer.alloc(4);
    const { bytesRead } = await handle.read(header, 0, 4, 0);
    if (bytesRead < 4) {
      throw new AppError({
        message: "Uploaded file is empty or too small to be a valid ZIP archive",
        statusCode: 400,
        code: "INVALID_ARCHIVE",
      });
    }

    const isPkHeader =
      header[0] === 0x50 &&
      header[1] === 0x4b &&
      ((header[2] === 0x03 && header[3] === 0x04) ||
        (header[2] === 0x05 && header[3] === 0x06) ||
        (header[2] === 0x07 && header[3] === 0x08));

    if (!isPkHeader) {
      throw new AppError({
        message: "Uploaded file does not have a valid ZIP file signature",
        statusCode: 400,
        code: "INVALID_ARCHIVE",
      });
    }
  } finally {
    await handle.close();
  }
}
