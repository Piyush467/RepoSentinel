import { z } from "zod";

export const repositorySourceTypeSchema = z.enum(["ZIP", "GITHUB"]);

export const ingestionStatusSchema = z.enum([
  "PENDING",
  "DOWNLOADING",
  "EXTRACTING",
  "INDEXING_FILES",
  "COMPLETED",
  "FAILED",
]);

const GITHUB_OWNER_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_REGEX = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_BRANCH_REGEX = /^[A-Za-z0-9._/-]{1,128}$/;

export function isValidGitHubRepositoryUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "github.com") return false;
    if (parsed.port !== "") return false;
    if (parsed.username !== "" || parsed.password !== "") return false;
    if (parsed.search !== "" || parsed.hash !== "") return false;

    const segments = parsed.pathname.replace(/\/+$/, "").split("/").filter(Boolean);
    if (segments.length < 2) return false;

    const owner = segments[0];
    let repo = segments[1];
    if (!owner || !repo) return false;

    if (repo.endsWith(".git")) {
      repo = repo.slice(0, -4);
    }

    if (!GITHUB_OWNER_REGEX.test(owner) || !GITHUB_REPO_REGEX.test(repo)) {
      return false;
    }

    if (repo === "." || repo === ".." || repo.includes("..")) {
      return false;
    }

    if (segments.length === 2) {
      return true;
    }

    if (segments[2] === "tree" && segments.length >= 4) {
      const branch = segments.slice(3).join("/");
      if (!GITHUB_BRANCH_REGEX.test(branch) || branch.includes("..")) {
        return false;
      }
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export const optionalRepositoryNameSchema = z
  .string()
  .trim()
  .max(100, "Repository name must be at most 100 characters")
  .refine((val) => val.length === 0 || val.length >= 2, {
    message: "Repository name must be at least 2 characters",
  })
  .optional();

export const optionalDescriptionSchema = z
  .string()
  .trim()
  .max(500, "Description must be at most 500 characters")
  .optional();

export const githubImportSchema = z.object({
  githubUrl: z
    .string()
    .trim()
    .url("Please enter a valid HTTPS GitHub repository URL")
    .refine(isValidGitHubRepositoryUrl, {
      message:
        "URL must be a public https://github.com/owner/repository or https://github.com/owner/repository/tree/branch URL",
    }),
  name: optionalRepositoryNameSchema,
  description: optionalDescriptionSchema,
});

export const zipUploadMetadataSchema = z.object({
  name: optionalRepositoryNameSchema,
  description: optionalDescriptionSchema,
});

export const repositoryFilesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  language: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(40).optional(),
  ),
  search: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    z.string().trim().max(120).optional(),
  ),
  analyzableOnly: z.preprocess((value) => {
    if (value === "true" || value === true) return true;
    if (value === "false" || value === false) return false;
    return undefined;
  }, z.boolean().optional()),
});

export const languageStatSchema = z.object({
  fileCount: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
});

export const repositoryIngestionJobSummarySchema = z.object({
  id: z.string(),
  sourceType: repositorySourceTypeSchema,
  status: ingestionStatusSchema,
  attempts: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const repositorySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  fullName: z.string(),
  description: z.string().nullable(),
  sourceType: repositorySourceTypeSchema,
  githubUrl: z.string().nullable(),
  githubOwner: z.string().nullable(),
  githubRepo: z.string().nullable(),
  defaultBranch: z.string(),
  commitSha: z.string().nullable(),
  status: ingestionStatusSchema,
  errorMessage: z.string().nullable(),
  totalFiles: z.number().int().nonnegative(),
  eligibleFiles: z.number().int().nonnegative(),
  directoryCount: z.number().int().nonnegative(),
  repositorySizeBytes: z.number().int().nonnegative(),
  totalSourceSizeBytes: z.number().int().nonnegative(),
  languageStats: z.record(z.string(), languageStatSchema),
  ingestionStartedAt: z.string().nullable(),
  ingestionCompletedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const repositoryDetailSchema = repositorySummarySchema.extend({
  latestJob: repositoryIngestionJobSummarySchema.nullable(),
});

export const repositoryStatusPayloadSchema = z.object({
  id: z.string(),
  status: ingestionStatusSchema,
  errorMessage: z.string().nullable(),
  totalFiles: z.number().int().nonnegative(),
  eligibleFiles: z.number().int().nonnegative(),
  directoryCount: z.number().int().nonnegative(),
  repositorySizeBytes: z.number().int().nonnegative(),
  totalSourceSizeBytes: z.number().int().nonnegative(),
  ingestionStartedAt: z.string().nullable(),
  ingestionCompletedAt: z.string().nullable(),
  latestJob: repositoryIngestionJobSummarySchema.nullable(),
});

export const repositoryFileItemSchema = z.object({
  id: z.string(),
  relativePath: z.string(),
  name: z.string(),
  extension: z.string(),
  language: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256Hash: z.string(),
  lineCount: z.number().int().nonnegative().nullable(),
  isGenerated: z.boolean(),
  isAnalyzable: z.boolean(),
  createdAt: z.string(),
});

export const paginationMetaSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalItems: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

export const paginatedRepositoryFilesSchema = z.object({
  items: z.array(repositoryFileItemSchema),
  pagination: paginationMetaSchema,
});

export const repositoryListResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repositories: z.array(repositorySummarySchema),
  }),
  timestamp: z.string(),
});

export const repositoryDetailResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    repository: repositoryDetailSchema,
  }),
  timestamp: z.string(),
});

export const repositoryStatusResponseSchema = z.object({
  status: z.literal("success"),
  data: repositoryStatusPayloadSchema,
  timestamp: z.string(),
});

export const repositoryFilesResponseSchema = z.object({
  status: z.literal("success"),
  data: paginatedRepositoryFilesSchema,
  timestamp: z.string(),
});

export const deleteRepositoryResponseSchema = z.object({
  status: z.literal("success"),
  data: z.object({
    deleted: z.boolean(),
    id: z.string(),
  }),
  timestamp: z.string(),
});

export type GithubImportInput = z.infer<typeof githubImportSchema>;
export type ZipUploadMetadataInput = z.infer<typeof zipUploadMetadataSchema>;
export type RepositoryFilesQuery = z.infer<typeof repositoryFilesQuerySchema>;
