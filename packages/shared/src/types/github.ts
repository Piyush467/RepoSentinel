import type { ApiSuccessResponse } from "./api.js";

export type GitHubConnectionType = "OAUTH" | "GITHUB_APP_INSTALLATION";
export type GitHubConnectionStatus = "ACTIVE" | "DISCONNECTED" | "ERROR";
export type GitHubPrState = "OPEN" | "CLOSED" | "MERGED";
export type GitHubPrFileStatus =
  "ADDED" | "MODIFIED" | "REMOVED" | "RENAMED" | "COPIED" | "CHANGED";
export type GitHubPrAnalysisStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
export type GitHubPrPublishStatus = "NOT_PUBLISHED" | "DRY_RUN_READY" | "PUBLISHED" | "FAILED";
export type GitHubPrReviewEvent = "opened" | "synchronize" | "reopened" | "ready_for_review";

export interface GitHubConfigStatusPayload {
  oauthConfigured: boolean;
  githubAppConfigured: boolean;
  webhookConfigured: boolean;
  encryptionConfigured: boolean;
  oauthRedirectUri: string | null;
  githubAppSlug: string | null;
  requiredPermissions: Array<{
    name: string;
    access: "read" | "write";
    reason: string;
  }>;
  supportedWebhookEvents: string[];
}

export interface GitHubConnectionSummary {
  id: string;
  connectionType: GitHubConnectionType;
  status: GitHubConnectionStatus;
  githubUserId: string;
  githubLogin: string;
  githubName: string | null;
  githubAvatarUrl: string | null;
  scopes: string[];
  tokenExpiresAt: string | null;
  lastValidatedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubInstallationSummary {
  id: string;
  installationId: number;
  accountId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  events: string[];
  suspendedAt: string | null;
  deletedAt: string | null;
  linkedReposCount: number;
  updatedAt: string;
}

export interface GitHubAccessibleRepoItem {
  githubRepoId: string;
  githubOwner: string;
  githubRepo: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  description: string | null;
  installationId: number | null;
  pushedAt: string | null;
}

export interface GitHubBranchMetadata {
  name: string;
  sha: string;
  protected: boolean;
}

export interface GitHubAutomationPolicy {
  autoReviewEnabled: boolean;
  autoPublishEnabled: boolean;
  dryRunOnly: boolean;
  reviewOnEvents: GitHubPrReviewEvent[];
  maxFilesPerPr: number;
}

export interface GitHubRepoLinkSummary {
  id: string;
  repositoryId: string;
  githubRepoId: string;
  githubOwner: string;
  githubRepo: string;
  fullName: string;
  htmlUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  branches: GitHubBranchMetadata[];
  lastSyncedAt: string | null;
  lastSyncedCommitSha: string | null;
  syncStatus: string;
  syncError: string | null;
  installationId: string | null;
  connectionId: string | null;
  automation: GitHubAutomationPolicy;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubPullRequestSummary {
  id: string;
  repoLinkId: string;
  repositoryId: string;
  prNumber: number;
  githubPrId: string;
  title: string;
  state: GitHubPrState;
  isDraft: boolean;
  authorLogin: string;
  baseBranch: string;
  baseSha: string;
  headBranch: string;
  headSha: string;
  htmlUrl: string;
  changedFilesCount: number;
  additions: number;
  deletions: number;
  lastFetchedAt: string | null;
  latestAnalysis: GitHubPrAnalysisSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubPullRequestFileItem {
  id: string;
  headSha: string;
  filename: string;
  previousFilename: string | null;
  status: GitHubPrFileStatus;
  additions: number;
  deletions: number;
  changes: number;
  patchTruncated: boolean;
  patchText: string | null;
  validRightLines: number[];
}

export interface GitHubMappedReviewComment {
  findingId: string;
  path: string;
  line: number;
  side: "RIGHT";
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
  confidence: number;
  category: string;
  title: string;
  body: string;
  explanation: string;
  recommendedFix: string;
}

export interface GitHubRejectedPrFinding {
  findingId?: string;
  title: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  reason: string;
}

export interface GitHubPublishPreviewPayload {
  prNumber: number;
  headSha: string;
  stale: boolean;
  canPublish: boolean;
  staleReason: string | null;
  event: "COMMENT";
  summaryMarkdown: string;
  comments: GitHubMappedReviewComment[];
  skippedDuplicatesCount: number;
  rejectedFindingsCount: number;
}

export interface GitHubPrAnalysisSummary {
  id: string;
  repoLinkId: string;
  pullRequestId: string;
  repositoryId: string;
  codeReviewId: string | null;
  headSha: string;
  triggerSource: string;
  webhookDeliveryId: string | null;
  status: GitHubPrAnalysisStatus;
  publishStatus: GitHubPrPublishStatus;
  totalChangedFiles: number;
  analyzedFilesCount: number;
  mappedFindingsCount: number;
  rejectedFindingsCount: number;
  summaryMarkdown: string | null;
  mappedComments: GitHubMappedReviewComment[];
  rejectedFindings: GitHubRejectedPrFinding[];
  publishPreview: GitHubPublishPreviewPayload | null;
  publishedReviewId: string | null;
  publishedHeadSha: string | null;
  publishedAt: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubPullRequestDetailPayload {
  pullRequest: GitHubPullRequestSummary;
  files: GitHubPullRequestFileItem[];
  analyses: GitHubPrAnalysisSummary[];
}

export interface GitHubOverviewPayload {
  config: GitHubConfigStatusPayload;
  connection: GitHubConnectionSummary | null;
  installations: GitHubInstallationSummary[];
}

export type GitHubOverviewApiResponse = ApiSuccessResponse<GitHubOverviewPayload>;
export type GitHubOAuthStartApiResponse = ApiSuccessResponse<{ authorizeUrl: string }>;
export type GitHubOAuthCallbackApiResponse = ApiSuccessResponse<{
  connection: GitHubConnectionSummary;
  redirectPath: string;
}>;
export type GitHubAccessibleReposApiResponse = ApiSuccessResponse<{
  items: GitHubAccessibleRepoItem[];
  page: number;
  limit: number;
  hasMore: boolean;
}>;
export type GitHubRepoLinkApiResponse = ApiSuccessResponse<{ link: GitHubRepoLinkSummary | null }>;
export type GitHubPullRequestsListApiResponse = ApiSuccessResponse<{
  link: GitHubRepoLinkSummary;
  items: GitHubPullRequestSummary[];
  page: number;
  limit: number;
}>;
export type GitHubPullRequestDetailApiResponse = ApiSuccessResponse<GitHubPullRequestDetailPayload>;
export type GitHubPrAnalysisApiResponse = ApiSuccessResponse<{ analysis: GitHubPrAnalysisSummary }>;
export type GitHubPublishPreviewApiResponse = ApiSuccessResponse<{
  preview: GitHubPublishPreviewPayload;
}>;
