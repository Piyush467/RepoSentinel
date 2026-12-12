export type RepositorySourceType = "ZIP" | "GITHUB";

export type IngestionStatus =
  "PENDING" | "DOWNLOADING" | "EXTRACTING" | "INDEXING_FILES" | "COMPLETED" | "FAILED";

export interface LanguageStat {
  fileCount: number;
  sizeBytes: number;
}

export type LanguageDistribution = Record<string, LanguageStat>;

export interface RepositoryIngestionJobSummary {
  id: string;
  sourceType: RepositorySourceType;
  status: IngestionStatus;
  attempts: number;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepositorySummary {
  id: string;
  name: string;
  fullName: string;
  description: string | null;
  sourceType: RepositorySourceType;
  githubUrl: string | null;
  githubOwner: string | null;
  githubRepo: string | null;
  defaultBranch: string;
  commitSha: string | null;
  status: IngestionStatus;
  errorMessage: string | null;
  totalFiles: number;
  eligibleFiles: number;
  directoryCount: number;
  repositorySizeBytes: number;
  totalSourceSizeBytes: number;
  languageStats: LanguageDistribution;
  ingestionStartedAt: string | null;
  ingestionCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepositoryDetail extends RepositorySummary {
  latestJob: RepositoryIngestionJobSummary | null;
}

export interface RepositoryStatusPayload {
  id: string;
  status: IngestionStatus;
  errorMessage: string | null;
  totalFiles: number;
  eligibleFiles: number;
  directoryCount: number;
  repositorySizeBytes: number;
  totalSourceSizeBytes: number;
  ingestionStartedAt: string | null;
  ingestionCompletedAt: string | null;
  latestJob: RepositoryIngestionJobSummary | null;
}

export interface RepositoryFileItem {
  id: string;
  relativePath: string;
  name: string;
  extension: string;
  language: string;
  sizeBytes: number;
  sha256Hash: string;
  lineCount: number | null;
  isGenerated: boolean;
  isAnalyzable: boolean;
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedRepositoryFiles {
  items: RepositoryFileItem[];
  pagination: PaginationMeta;
}

export interface DeleteRepositoryPayload {
  deleted: boolean;
  id: string;
}
