import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env.js";

const SAFE_REPO_ID_REGEX = /^[A-Za-z0-9_-]{4,64}$/;

export function getStorageRoot(): string {
  return env.REPOSITORY_STORAGE_PATH;
}

export function getTempUploadsRoot(): string {
  return path.join(getStorageRoot(), "_tmp");
}

export function getRepositoriesRoot(): string {
  return path.join(getStorageRoot(), "repos");
}

export function assertPathWithinBase(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);

  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error("Path escapes assigned storage boundary");
  }

  return resolvedTarget;
}

export function assertStrictChildWithinBase(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);

  if (!resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)) {
    throw new Error("Target path must stay strictly inside assigned repository directory");
  }

  return resolvedTarget;
}

export function resolveRepositoryStorageDir(repositoryId: string): string {
  if (!SAFE_REPO_ID_REGEX.test(repositoryId)) {
    throw new Error(`Invalid repository ID for storage path: ${repositoryId}`);
  }

  const reposRoot = getRepositoriesRoot();
  return assertStrictChildWithinBase(reposRoot, path.join(reposRoot, repositoryId));
}

export async function ensureStorageDirectories(): Promise<void> {
  await fs.mkdir(getTempUploadsRoot(), { recursive: true });
  await fs.mkdir(getRepositoriesRoot(), { recursive: true });
}

export async function prepareCleanRepositoryDir(repositoryId: string): Promise<string> {
  await ensureStorageDirectories();
  const repoDir = resolveRepositoryStorageDir(repositoryId);
  await fs.rm(repoDir, { recursive: true, force: true });
  await fs.mkdir(repoDir, { recursive: true });
  return repoDir;
}

export async function removeRepositoryStorageDir(repositoryId: string): Promise<void> {
  const repoDir = resolveRepositoryStorageDir(repositoryId);
  await fs.rm(repoDir, { recursive: true, force: true });
}

export async function removeTempFileSafely(filePath: string | undefined): Promise<void> {
  if (!filePath) return;
  const tempRoot = getTempUploadsRoot();
  const resolved = assertPathWithinBase(tempRoot, filePath);
  await fs.rm(resolved, { force: true });
}
