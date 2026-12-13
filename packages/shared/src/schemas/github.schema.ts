import { z } from "zod";

function wrapApiSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    status: z.literal("success"),
    data: dataSchema,
    timestamp: z.string(),
  });
}

export const githubConnectionTypeSchema = z.enum(["OAUTH", "GITHUB_APP_INSTALLATION"]);
export const githubConnectionStatusSchema = z.enum(["ACTIVE", "DISCONNECTED", "ERROR"]);
export const githubPrStateSchema = z.enum(["OPEN", "CLOSED", "MERGED"]);
export const githubPrFileStatusSchema = z.enum([
  "ADDED",
  "MODIFIED",
  "REMOVED",
  "RENAMED",
  "COPIED",
  "CHANGED",
]);
export const githubPrAnalysisStatusSchema = z.enum([
  "QUEUED",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
]);
export const githubPrPublishStatusSchema = z.enum([
  "NOT_PUBLISHED",
  "DRY_RUN_READY",
  "PUBLISHED",
  "FAILED",
]);
export const githubPrReviewEventSchema = z.enum([
  "opened",
  "synchronize",
  "reopened",
  "ready_for_review",
]);

function hasControlCharacter(value: string): boolean {
  for (let idx = 0; idx < value.length; idx++) {
    const code = value.charCodeAt(idx);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export const githubOAuthStartBodySchema = z.object({
  redirectPath: z
    .string()
    .trim()
    .max(200)
    .refine(
      (val) =>
        val.startsWith("/") &&
        !val.startsWith("//") &&
        !val.includes("\\") &&
        !hasControlCharacter(val),
      {
        message: "Redirect path must be a safe relative path",
      },
    )
    .optional(),
});

export const githubOAuthCallbackBodySchema = z.object({
  code: z.string().trim().min(1).max(500),
  state: z.string().trim().min(16).max(500),
});

export const githubAccessibleReposQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const githubConnectRepoBodySchema = z.object({
  githubOwner: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_.-]+$/),
  githubRepo: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_.-]+$/),
  installationId: z.coerce.number().int().positive().optional(),
});

export const githubSyncRepoBodySchema = z.object({
  reingest: z.boolean().default(false),
});

export const githubAutomationPolicyBodySchema = z.object({
  autoReviewEnabled: z.boolean().optional(),
  autoPublishEnabled: z.boolean().optional(),
  dryRunOnly: z.boolean().optional(),
  reviewOnEvents: z.array(githubPrReviewEventSchema).min(1).max(4).optional(),
  maxFilesPerPr: z.coerce.number().int().min(1).max(50).optional(),
});

export const githubPullRequestsQuerySchema = z.object({
  state: z.enum(["open", "closed", "all"]).default("open"),
  page: z.coerce.number().int().min(1).max(50).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  refresh: z.coerce.boolean().default(false),
});

export const githubPrNumberParamSchema = z.object({
  id: z.string().trim().min(1),
  prNumber: z.coerce.number().int().positive(),
});

export const githubPrAnalysisParamSchema = z.object({
  id: z.string().trim().min(1),
  prNumber: z.coerce.number().int().positive(),
  analysisId: z.string().trim().min(1),
});

export const githubPublishReviewBodySchema = z.object({
  confirmPublish: z.literal(true),
  selectedFindingIds: z.array(z.string().min(1)).max(50).optional(),
});

export const githubConfigStatusSchema = z.object({
  oauthConfigured: z.boolean(),
  githubAppConfigured: z.boolean(),
  webhookConfigured: z.boolean(),
  encryptionConfigured: z.boolean(),
  oauthRedirectUri: z.string().nullable(),
  githubAppSlug: z.string().nullable(),
  requiredPermissions: z.array(
    z.object({
      name: z.string(),
      access: z.enum(["read", "write"]),
      reason: z.string(),
    }),
  ),
  supportedWebhookEvents: z.array(z.string()),
});

export const githubConnectionSummarySchema = z.object({
  id: z.string(),
  connectionType: githubConnectionTypeSchema,
  status: githubConnectionStatusSchema,
  githubUserId: z.string(),
  githubLogin: z.string(),
  githubName: z.string().nullable(),
  githubAvatarUrl: z.string().nullable(),
  scopes: z.array(z.string()),
  tokenExpiresAt: z.string().nullable(),
  lastValidatedAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const githubInstallationSummarySchema = z.object({
  id: z.string(),
  installationId: z.number().int(),
  accountId: z.string(),
  accountLogin: z.string(),
  accountType: z.string(),
  repositorySelection: z.string(),
  permissions: z.record(z.string(), z.string()),
  events: z.array(z.string()),
  suspendedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  linkedReposCount: z.number().int(),
  updatedAt: z.string(),
});

export const githubAccessibleRepoItemSchema = z.object({
  githubRepoId: z.string(),
  githubOwner: z.string(),
  githubRepo: z.string(),
  fullName: z.string(),
  htmlUrl: z.string(),
  defaultBranch: z.string(),
  isPrivate: z.boolean(),
  description: z.string().nullable(),
  installationId: z.number().int().nullable(),
  pushedAt: z.string().nullable(),
});

export const githubBranchMetadataSchema = z.object({
  name: z.string(),
  sha: z.string(),
  protected: z.boolean(),
});

export const githubAutomationPolicySchema = z.object({
  autoReviewEnabled: z.boolean(),
  autoPublishEnabled: z.boolean(),
  dryRunOnly: z.boolean(),
  reviewOnEvents: z.array(githubPrReviewEventSchema),
  maxFilesPerPr: z.number().int(),
});

export const githubRepoLinkSummarySchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  githubRepoId: z.string(),
  githubOwner: z.string(),
  githubRepo: z.string(),
  fullName: z.string(),
  htmlUrl: z.string(),
  defaultBranch: z.string(),
  isPrivate: z.boolean(),
  branches: z.array(githubBranchMetadataSchema),
  lastSyncedAt: z.string().nullable(),
  lastSyncedCommitSha: z.string().nullable(),
  syncStatus: z.string(),
  syncError: z.string().nullable(),
  installationId: z.string().nullable(),
  connectionId: z.string().nullable(),
  automation: githubAutomationPolicySchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const githubMappedReviewCommentSchema = z.object({
  findingId: z.string(),
  path: z.string(),
  line: z.number().int(),
  side: z.literal("RIGHT"),
  severity: z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"]),
  confidence: z.number(),
  category: z.string(),
  title: z.string(),
  body: z.string(),
  explanation: z.string(),
  recommendedFix: z.string(),
});

export const githubRejectedPrFindingSchema = z.object({
  findingId: z.string().optional(),
  title: z.string(),
  relativePath: z.string(),
  startLine: z.number().int(),
  endLine: z.number().int(),
  reason: z.string(),
});

export const githubPublishPreviewSchema = z.object({
  prNumber: z.number().int(),
  headSha: z.string(),
  stale: z.boolean(),
  canPublish: z.boolean(),
  staleReason: z.string().nullable(),
  event: z.literal("COMMENT"),
  summaryMarkdown: z.string(),
  comments: z.array(githubMappedReviewCommentSchema),
  skippedDuplicatesCount: z.number().int(),
  rejectedFindingsCount: z.number().int(),
});

export const githubPrAnalysisSummarySchema = z.object({
  id: z.string(),
  repoLinkId: z.string(),
  pullRequestId: z.string(),
  repositoryId: z.string(),
  codeReviewId: z.string().nullable(),
  headSha: z.string(),
  triggerSource: z.string(),
  webhookDeliveryId: z.string().nullable(),
  status: githubPrAnalysisStatusSchema,
  publishStatus: githubPrPublishStatusSchema,
  totalChangedFiles: z.number().int(),
  analyzedFilesCount: z.number().int(),
  mappedFindingsCount: z.number().int(),
  rejectedFindingsCount: z.number().int(),
  summaryMarkdown: z.string().nullable(),
  mappedComments: z.array(githubMappedReviewCommentSchema),
  rejectedFindings: z.array(githubRejectedPrFindingSchema),
  publishPreview: githubPublishPreviewSchema.nullable(),
  publishedReviewId: z.string().nullable(),
  publishedHeadSha: z.string().nullable(),
  publishedAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const githubPullRequestSummarySchema = z.object({
  id: z.string(),
  repoLinkId: z.string(),
  repositoryId: z.string(),
  prNumber: z.number().int(),
  githubPrId: z.string(),
  title: z.string(),
  state: githubPrStateSchema,
  isDraft: z.boolean(),
  authorLogin: z.string(),
  baseBranch: z.string(),
  baseSha: z.string(),
  headBranch: z.string(),
  headSha: z.string(),
  htmlUrl: z.string(),
  changedFilesCount: z.number().int(),
  additions: z.number().int(),
  deletions: z.number().int(),
  lastFetchedAt: z.string().nullable(),
  latestAnalysis: githubPrAnalysisSummarySchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const githubPullRequestFileItemSchema = z.object({
  id: z.string(),
  headSha: z.string(),
  filename: z.string(),
  previousFilename: z.string().nullable(),
  status: githubPrFileStatusSchema,
  additions: z.number().int(),
  deletions: z.number().int(),
  changes: z.number().int(),
  patchTruncated: z.boolean(),
  patchText: z.string().nullable(),
  validRightLines: z.array(z.number().int()),
});

export const githubOverviewResponseSchema = wrapApiSuccessSchema(
  z.object({
    config: githubConfigStatusSchema,
    connection: githubConnectionSummarySchema.nullable(),
    installations: z.array(githubInstallationSummarySchema),
  }),
);

export const githubOAuthStartResponseSchema = wrapApiSuccessSchema(
  z.object({ authorizeUrl: z.string() }),
);

export const githubOAuthCallbackResponseSchema = wrapApiSuccessSchema(
  z.object({
    connection: githubConnectionSummarySchema,
    redirectPath: z.string(),
  }),
);

export const githubAccessibleReposResponseSchema = wrapApiSuccessSchema(
  z.object({
    items: z.array(githubAccessibleRepoItemSchema),
    page: z.number().int(),
    limit: z.number().int(),
    hasMore: z.boolean(),
  }),
);

export const githubRepoLinkResponseSchema = wrapApiSuccessSchema(
  z.object({
    link: githubRepoLinkSummarySchema.nullable(),
  }),
);

export const githubPullRequestsListResponseSchema = wrapApiSuccessSchema(
  z.object({
    link: githubRepoLinkSummarySchema,
    items: z.array(githubPullRequestSummarySchema),
    page: z.number().int(),
    limit: z.number().int(),
  }),
);

export const githubPullRequestDetailResponseSchema = wrapApiSuccessSchema(
  z.object({
    pullRequest: githubPullRequestSummarySchema,
    files: z.array(githubPullRequestFileItemSchema),
    analyses: z.array(githubPrAnalysisSummarySchema),
  }),
);

export const githubPrAnalysisResponseSchema = wrapApiSuccessSchema(
  z.object({
    analysis: githubPrAnalysisSummarySchema,
  }),
);

export const githubPublishPreviewResponseSchema = wrapApiSuccessSchema(
  z.object({
    preview: githubPublishPreviewSchema,
  }),
);
