import {
  aiHealthResponseSchema,
  analyticsActivityResponseSchema,
  authResponseSchema,
  changeImpactAnalysisResponseSchema,
  changePasswordResponseSchema,
  chunksListResponseSchema,
  circularDependenciesResponseSchema,
  codeDependenciesResponseSchema,
  codeIntelligenceStatusResponseSchema,
  codeIntelligenceSummaryResponseSchema,
  codeReviewAnalyticsSummaryResponseSchema,
  codeReviewAnalyticsTrendsResponseSchema,
  codeReviewDetailResponseSchema,
  codeReviewListResponseSchema,
  codeReviewResponseSchema,
  codeSymbolDetailResponseSchema,
  codeSymbolsResponseSchema,
  conversationDetailResponseSchema,
  createConversationResponseSchema,
  deleteConversationResponseSchema,
  deleteRepositoryResponseSchema,
  dependencyGraphResponseSchema,
  fileCodeIntelligenceResponseSchema,
  fileImpactResponseSchema,
  findingDetailResponseSchema,
  findingsListResponseSchema,
  githubAccessibleReposResponseSchema,
  githubOAuthCallbackResponseSchema,
  githubOAuthStartResponseSchema,
  githubOverviewResponseSchema,
  githubPrAnalysisResponseSchema,
  githubPublishPreviewResponseSchema,
  githubPullRequestDetailResponseSchema,
  githubPullRequestsListResponseSchema,
  githubRepoLinkResponseSchema,
  globalAnalyticsOverviewResponseSchema,
  healthCheckResponseSchema,
  indexingOverviewResponseSchema,
  listConversationsResponseSchema,
  logoutResponseSchema,
  meResponseSchema,
  proposedPatchResponseSchema,
  qualitySummaryResponseSchema,
  ragHealthResponseSchema,
  refactoringRecommendationsListResponseSchema,
  repositoryAnalyticsHistoryResponseSchema,
  repositoryAnalyticsResponseSchema,
  repositoryDetailResponseSchema,
  repositoryFilesResponseSchema,
  repositoryHealthListResponseSchema,
  repositoryListResponseSchema,
  repositorySearchResponseSchema,
  repositoryStatusResponseSchema,
  reviewFindingsListResponseSchema,
  reviewFindingUpdateResponseSchema,
  scanDetailResponseSchema,
  scanListResponseSchema,
  securityAnalyticsFindingsResponseSchema,
  securityAnalyticsSummaryResponseSchema,
  securityAnalyticsTrendsResponseSchema,
  securitySummaryResponseSchema,
  sendAssistantMessageResponseSchema,
  triggerCodeIntelligenceResponseSchema,
  triggerIndexingResponseSchema,
  triggerScanResponseSchema,
  type AiHealthSummaryPayload,
  type AnalyticsActivityItem,
  type AnalyticsFilterQuery,
  type ChangeImpactAnalysisPayload,
  type ChangeImpactInput,
  type ChangePasswordInput,
  type ChunksQuery,
  type CircularDependenciesPayload,
  type CodeDependenciesQuery,
  type CodeIntelligenceRunSummary,
  type CodeIntelligenceSummary,
  type CodeReviewAnalyticsSummaryPayload,
  type CodeReviewAnalyticsTrendsPayload,
  type CodeReviewDetailPayload,
  type CodeReviewSummary,
  type CodeSymbolItem,
  type CodeSymbolsQuery,
  type ConversationDetail,
  type ConversationSummary,
  type CreateCodeReviewInput,
  type CreateConversationInput,
  type CrossRepoSecurityFindingRow,
  type DeleteRepositoryPayload,
  type DependencyGraphData,
  type FileCodeIntelligencePayload,
  type FileImpactPayload,
  type FindingsQuery,
  type FindingStatus,
  type GeneratePatchInput,
  type GenerateReportInput,
  type GitHubAccessibleRepoItem,
  type GitHubAutomationPolicy,
  type GitHubConnectionSummary,
  type GitHubOverviewPayload,
  type GitHubPrAnalysisSummary,
  type GitHubPublishPreviewPayload,
  type GitHubPullRequestDetailPayload,
  type GitHubPullRequestSummary,
  type GitHubRepoLinkSummary,
  type GithubImportInput,
  type GlobalAnalyticsOverviewPayload,
  type HealthCheckData,
  type IndexingRunSummary,
  type ListCodeReviewsQuery,
  type LoginInput,
  type PaginatedCodeChunks,
  type PaginatedCodeDependencies,
  type PaginatedCodeSymbols,
  type PaginatedRepositoryFiles,
  type PaginatedScanFindings,
  type PaginationMeta,
  type ProposedPatchItem,
  type PublicUser,
  type QualitySummaryPayload,
  type RagIndexingHealthPayload,
  type RagSearchRequestInput,
  type RefactoringRecommendationItem,
  type RegisterInput,
  type RepositoryAnalyticsHistoryPayload,
  type RepositoryAnalyticsPayload,
  type RepositoryDetail,
  type RepositoryFilesQuery,
  type RepositoryHealthScore,
  type ReviewFindingItem,
  type ReviewFindingsQuery,
  type ReviewFindingStatus,
  type ReviewRecommendationsQuery,
  type SecurityAnalyticsFindingsQuery,
  type SecurityAnalyticsSummaryPayload,
  type SecurityAnalyticsTrendsPayload,
  type SendAssistantMessageInput,
  type SendAssistantMessagePayload,
  type RepositoryIndexingOverviewPayload,
  type RepositoryScanSummary,
  type RepositorySearchPayload,
  type RepositoryStatusPayload,
  type RepositorySummary,
  type ScanFindingItem,
  type SecuritySummaryPayload,
} from "@reposentinel/shared";
import { z } from "zod";

const DEFAULT_API_BASE_URL = "http://localhost:4000/api/v1";

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!configured) {
    return DEFAULT_API_BASE_URL;
  }
  return configured.replace(/\/+$/, "");
}

const apiErrorBodySchema = z.object({
  status: z.literal("error"),
  code: z.string(),
  message: z.string(),
  details: z
    .array(
      z.object({
        field: z.string().optional(),
        message: z.string(),
      }),
    )
    .optional(),
});

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly details?: Array<{ field?: string; message: string }>;

  constructor(
    message: string,
    statusCode: number,
    code?: string,
    details?: Array<{ field?: string; message: string }>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string,
): Promise<ApiClientError> {
  const rawBody: unknown = await response.json().catch(() => null);
  const parsedError = apiErrorBodySchema.safeParse(rawBody);

  if (parsedError.success) {
    return new ApiClientError(
      parsedError.data.message,
      response.status,
      parsedError.data.code,
      parsedError.data.details,
    );
  }

  return new ApiClientError(`${fallbackMessage} (HTTP ${response.status})`, response.status);
}

let inFlightRefreshPromise: Promise<PublicUser | null> | null = null;

export async function refreshAuthSession(): Promise<PublicUser | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = (async () => {
    const response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const rawBody: unknown = await response.json().catch(() => null);
    const parsed = authResponseSchema.safeParse(rawBody);
    return parsed.success ? parsed.data.data.user : null;
  })().finally(() => {
    inFlightRefreshPromise = null;
  });

  return inFlightRefreshPromise;
}

async function fetchWithAuthRefresh(
  input: string,
  init: RequestInit,
  allowRefresh = true,
): Promise<Response> {
  const response = await fetch(input, {
    ...init,
    credentials: "include",
    cache: "no-store",
  });

  if (response.status === 401 && allowRefresh) {
    const refreshedUser = await refreshAuthSession();
    if (refreshedUser) {
      return fetch(input, {
        ...init,
        credentials: "include",
        cache: "no-store",
      });
    }
  }

  return response;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthCheckData> {
  const response = await fetch(`${getApiBaseUrl()}/health`, {
    method: "GET",
    credentials: "include",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
    signal,
  });

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = healthCheckResponseSchema.safeParse(rawBody);

  if (parsed.success) {
    return parsed.data.data;
  }

  if (!response.ok) {
    throw new ApiClientError(`Health endpoint returned HTTP ${response.status}`, response.status);
  }

  throw new ApiClientError("Unexpected response shape from /api/v1/health", response.status);
}

export async function fetchCurrentUser(signal?: AbortSignal): Promise<PublicUser | null> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/auth/me`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal,
    },
    true,
  );

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to verify current session");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = meResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /api/v1/auth/me", response.status);
  }

  return parsed.data.data.user;
}

export async function registerAccount(payload: RegisterInput): Promise<PublicUser> {
  const response = await fetch(`${getApiBaseUrl()}/auth/register`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, "Registration failed");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = authResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/auth/register",
      response.status,
    );
  }

  return parsed.data.data.user;
}

export async function loginAccount(payload: LoginInput): Promise<PublicUser> {
  const response = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, "Login failed");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = authResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /api/v1/auth/login", response.status);
  }

  return parsed.data.data.user;
}

export async function logoutAccount(): Promise<boolean> {
  const response = await fetch(`${getApiBaseUrl()}/auth/logout`, {
    method: "POST",
    credentials: "include",
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, "Logout failed");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = logoutResponseSchema.safeParse(rawBody);
  return parsed.success ? parsed.data.data.loggedOut : true;
}

export async function changeAccountPassword(payload: ChangePasswordInput): Promise<boolean> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/auth/change-password`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to change password");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = changePasswordResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/auth/change-password",
      response.status,
    );
  }

  return parsed.data.data.passwordChanged;
}

export async function fetchRepositories(signal?: AbortSignal): Promise<RepositorySummary[]> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repositories");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories",
      response.status,
    );
  }

  return parsed.data.data.repositories;
}

export async function fetchRepositoryDetail(
  id: string,
  signal?: AbortSignal,
): Promise<RepositoryDetail> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(id)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repository details");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/:id",
      response.status,
    );
  }

  return parsed.data.data.repository;
}

export async function fetchRepositoryStatus(
  id: string,
  signal?: AbortSignal,
): Promise<RepositoryStatusPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(id)}/status`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repository status");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryStatusResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/:id/status",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function fetchRepositoryFiles(
  id: string,
  query: Partial<RepositoryFilesQuery> = {},
  signal?: AbortSignal,
): Promise<PaginatedRepositoryFiles> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.language) params.set("language", query.language);
  if (query.search) params.set("search", query.search);
  if (query.analyzableOnly !== undefined) {
    params.set("analyzableOnly", String(query.analyzableOnly));
  }

  const queryString = params.toString();
  const url = `${getApiBaseUrl()}/repositories/${encodeURIComponent(id)}/files${
    queryString ? `?${queryString}` : ""
  }`;

  const response = await fetchWithAuthRefresh(
    url,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repository files");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryFilesResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/:id/files",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function importGithubRepository(
  payload: GithubImportInput,
): Promise<RepositoryDetail> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/github`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to import GitHub repository");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/github",
      response.status,
    );
  }

  return parsed.data.data.repository;
}

function sendMultipartUploadXhr(params: {
  file: File;
  name?: string;
  description?: string;
  onProgress?: (percent: number) => void;
}): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${getApiBaseUrl()}/repositories/upload`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && params.onProgress) {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        params.onProgress(percent);
      }
    };

    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body });
    };

    xhr.onerror = () => {
      reject(new ApiClientError("Network error while uploading repository archive", 0));
    };

    const formData = new FormData();
    formData.append("archive", params.file);
    if (params.name && params.name.trim() !== "") {
      formData.append("name", params.name.trim());
    }
    if (params.description && params.description.trim() !== "") {
      formData.append("description", params.description.trim());
    }

    xhr.send(formData);
  });
}

export async function uploadRepositoryZip(params: {
  file: File;
  name?: string;
  description?: string;
  onProgress?: (percent: number) => void;
}): Promise<RepositoryDetail> {
  let result = await sendMultipartUploadXhr(params);

  if (result.status === 401) {
    const refreshed = await refreshAuthSession();
    if (refreshed) {
      result = await sendMultipartUploadXhr(params);
    }
  }

  if (result.status < 200 || result.status >= 300) {
    const parsedErr = apiErrorBodySchema.safeParse(result.body);
    if (parsedErr.success) {
      throw new ApiClientError(
        parsedErr.data.message,
        result.status,
        parsedErr.data.code,
        parsedErr.data.details,
      );
    }
    throw new ApiClientError(`Archive upload failed (HTTP ${result.status})`, result.status);
  }

  const parsed = repositoryDetailResponseSchema.safeParse(result.body);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/upload",
      result.status,
    );
  }

  return parsed.data.data.repository;
}

export async function retryRepositoryIngestion(id: string): Promise<RepositoryDetail> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(id)}/retry`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to retry repository ingestion");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositoryDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /api/v1/repositories/:id/retry",
      response.status,
    );
  }

  return parsed.data.data.repository;
}

export async function deleteRepository(id: string): Promise<DeleteRepositoryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to delete repository");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = deleteRepositoryResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from DELETE /api/v1/repositories/:id",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function fetchCodeIntelligenceSummary(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<CodeIntelligenceSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-intelligence`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch code intelligence summary");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeIntelligenceSummaryResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /code-intelligence", response.status);
  }

  return parsed.data.data;
}

export async function fetchCodeIntelligenceStatus(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<{ repositoryId: string; latestRun: CodeIntelligenceRunSummary | null }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-intelligence/status`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch code intelligence status");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeIntelligenceStatusResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /code-intelligence/status",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function triggerCodeIntelligenceAnalysis(
  repositoryId: string,
): Promise<CodeIntelligenceRunSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-intelligence/analyze`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to trigger code intelligence analysis");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = triggerCodeIntelligenceResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /code-intelligence/analyze",
      response.status,
    );
  }

  return parsed.data.data.run;
}

export async function fetchRepositorySymbols(
  repositoryId: string,
  query: Partial<CodeSymbolsQuery> = {},
  signal?: AbortSignal,
): Promise<PaginatedCodeSymbols> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.language) params.set("language", query.language);
  if (query.kind) params.set("kind", query.kind);
  if (query.exportedOnly !== undefined) params.set("exportedOnly", String(query.exportedOnly));
  if (query.filePath) params.set("filePath", query.filePath);
  if (query.search) params.set("search", query.search);

  const qs = params.toString();
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/symbols${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repository symbols");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeSymbolsResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /symbols", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositorySymbolDetail(
  repositoryId: string,
  symbolId: string,
  signal?: AbortSignal,
): Promise<CodeSymbolItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/symbols/${encodeURIComponent(symbolId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch symbol detail");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeSymbolDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /symbols/:symbolId", response.status);
  }

  return parsed.data.data.symbol;
}

export async function fetchFileCodeIntelligence(
  repositoryId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<FileCodeIntelligencePayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/files/${encodeURIComponent(fileId)}/symbols`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch file intelligence");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = fileCodeIntelligenceResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /files/:fileId/symbols",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function fetchRepositoryDependencies(
  repositoryId: string,
  query: Partial<CodeDependenciesQuery> = {},
  signal?: AbortSignal,
): Promise<PaginatedCodeDependencies> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.resolutionStatus) params.set("resolutionStatus", query.resolutionStatus);
  if (query.dependencyType) params.set("dependencyType", query.dependencyType);
  if (query.sourcePath) params.set("sourcePath", query.sourcePath);
  if (query.search) params.set("search", query.search);

  const qs = params.toString();
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/dependencies${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch repository dependencies");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeDependenciesResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /dependencies", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryDependencyGraph(
  repositoryId: string,
  maxNodes = 120,
  signal?: AbortSignal,
): Promise<DependencyGraphData> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/dependencies/graph?maxNodes=${maxNodes}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch dependency graph");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = dependencyGraphResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /dependencies/graph", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryCircularDependencies(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<CircularDependenciesPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/dependencies/cycles`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch circular dependencies");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = circularDependenciesResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /dependencies/cycles",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function fetchRepositoryFileImpact(
  repositoryId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<FileImpactPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/dependencies/impact/${encodeURIComponent(fileId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch file impact analysis");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = fileImpactResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from /dependencies/impact/:fileId",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function triggerRepositoryScan(repositoryId: string): Promise<RepositoryScanSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/scans`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to start static security scan");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = triggerScanResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from POST /scans", response.status);
  }

  return parsed.data.data.scan;
}

export async function fetchRepositoryScans(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryScanSummary[]> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/scans`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch security scans");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = scanListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /scans", response.status);
  }

  return parsed.data.data.scans;
}

export async function fetchRepositoryScanDetail(
  repositoryId: string,
  scanId: string,
  signal?: AbortSignal,
): Promise<RepositoryScanSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/scans/${encodeURIComponent(scanId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch scan detail");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = scanDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /scans/:scanId", response.status);
  }

  return parsed.data.data.scan;
}

export async function fetchRepositoryFindings(
  repositoryId: string,
  query: Partial<FindingsQuery> = {},
  signal?: AbortSignal,
): Promise<PaginatedScanFindings> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.category) params.set("category", query.category);
  if (query.severity) params.set("severity", query.severity);
  if (query.status) params.set("status", query.status);
  if (query.tool) params.set("tool", query.tool);
  if (query.search) params.set("search", query.search);
  if (query.filePath) params.set("filePath", query.filePath);

  const qs = params.toString();
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/findings${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch security findings");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = findingsListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /findings", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryFindingDetail(
  repositoryId: string,
  findingId: string,
  signal?: AbortSignal,
): Promise<ScanFindingItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/findings/${encodeURIComponent(findingId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch finding detail");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = findingDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /findings/:id", response.status);
  }

  return parsed.data.data.finding;
}

export async function updateRepositoryFindingStatus(
  repositoryId: string,
  findingId: string,
  status: FindingStatus,
): Promise<ScanFindingItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/findings/${encodeURIComponent(findingId)}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ status }),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to update finding status");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = findingDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from PATCH /findings/:id/status",
      response.status,
    );
  }

  return parsed.data.data.finding;
}

export async function fetchRepositorySecuritySummary(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<SecuritySummaryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/security/summary`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch security summary");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = securitySummaryResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /security/summary", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryQualitySummary(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<QualitySummaryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/quality/summary`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch code quality summary");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = qualitySummaryResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from /quality/summary", response.status);
  }

  return parsed.data.data;
}

export async function triggerRepositoryIndexing(repositoryId: string): Promise<IndexingRunSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/indexing`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to enqueue RAG indexing job");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = triggerIndexingResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from POST /indexing", response.status);
  }

  return parsed.data.data.run;
}

export async function fetchRepositoryIndexingOverview(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryIndexingOverviewPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/indexing`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch indexing status");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = indexingOverviewResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /indexing", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryRagHealth(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RagIndexingHealthPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/indexing/health`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch vector store health");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = ragHealthResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /indexing/health",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function searchRepositoryCode(
  repositoryId: string,
  payload: RagSearchRequestInput,
): Promise<RepositorySearchPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/search`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to execute hybrid repository search");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = repositorySearchResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from POST /search", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryChunks(
  repositoryId: string,
  query: Partial<ChunksQuery> = {},
  signal?: AbortSignal,
): Promise<PaginatedCodeChunks> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.language) params.set("language", query.language);
  if (query.chunkType) params.set("chunkType", query.chunkType);
  if (query.indexingStatus) params.set("indexingStatus", query.indexingStatus);
  if (query.search) params.set("search", query.search);

  const qs = params.toString();
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/chunks${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch indexed chunks");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = chunksListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /chunks", response.status);
  }

  return parsed.data.data;
}

export async function fetchAiHealth(signal?: AbortSignal): Promise<AiHealthSummaryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/ai/health`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch AI provider health");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = aiHealthResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /ai/health", response.status);
  }

  return parsed.data.data;
}

export async function fetchRepositoryConversations(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<ConversationSummary[]> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/assistant/conversations`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch assistant conversations");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = listConversationsResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /assistant/conversations",
      response.status,
    );
  }

  return parsed.data.data.items;
}

export async function createRepositoryConversation(
  repositoryId: string,
  input: CreateConversationInput = {},
): Promise<ConversationSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/assistant/conversations`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to create conversation");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = createConversationResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from POST /assistant/conversations",
      response.status,
    );
  }

  return parsed.data.data.conversation;
}

export async function fetchRepositoryConversationDetail(
  repositoryId: string,
  conversationId: string,
  signal?: AbortSignal,
): Promise<ConversationDetail> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/assistant/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch conversation messages");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = conversationDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /assistant/conversations/:conversationId",
      response.status,
    );
  }

  return parsed.data.data.conversation;
}

export async function deleteRepositoryConversation(
  repositoryId: string,
  conversationId: string,
): Promise<{ deleted: boolean; id: string }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/assistant/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "DELETE",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to delete conversation");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = deleteConversationResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from DELETE /assistant/conversations/:conversationId",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function sendRepositoryAssistantMessageStream(
  repositoryId: string,
  conversationId: string,
  input: SendAssistantMessageInput,
  options: {
    signal?: AbortSignal;
    onStatus?: (event: { node: string; stage: string }) => void;
  } = {},
): Promise<SendAssistantMessagePayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/assistant/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(input),
      signal: options.signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to generate assistant response");
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    const rawBody: unknown = await response.json().catch(() => null);
    const parsed = sendAssistantMessageResponseSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiClientError("Unexpected response shape from POST /messages", response.status);
    }
    return parsed.data.data;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: SendAssistantMessagePayload | null = null;

  const processBlock = (block: string) => {
    const lines = block.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawJson = dataLines.join("\n");
    const parsedJson = JSON.parse(rawJson) as Record<string, unknown>;

    if (eventName === "status") {
      if (typeof parsedJson.stage === "string") {
        options.onStatus?.({
          node: typeof parsedJson.node === "string" ? parsedJson.node : "workflow",
          stage: parsedJson.stage,
        });
      }
    } else if (eventName === "error") {
      throw new ApiClientError(
        typeof parsedJson.message === "string" ? parsedJson.message : "Assistant generation failed",
        502,
        typeof parsedJson.code === "string" ? parsedJson.code : undefined,
      );
    } else if (eventName === "message") {
      const wrapped = sendAssistantMessageResponseSchema.shape.data.safeParse(parsedJson);
      if (!wrapped.success) {
        throw new ApiClientError("Malformed assistant message payload from stream", 502);
      }
      finalPayload = wrapped.data;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) {
        processBlock(block);
      }
      sepIdx = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processBlock(buffer.trim());
  }

  if (!finalPayload) {
    throw new ApiClientError("Assistant stream ended without a validated response", 502);
  }

  return finalPayload;
}

export async function createRepositoryCodeReview(
  repositoryId: string,
  input: Partial<CreateCodeReviewInput> = {},
): Promise<CodeReviewSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to start AI code review");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeReviewResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from POST /code-reviews", response.status);
  }

  return parsed.data.data.review;
}

export async function fetchRepositoryCodeReviews(
  repositoryId: string,
  query: Partial<ListCodeReviewsQuery> = {},
  signal?: AbortSignal,
): Promise<{ items: CodeReviewSummary[]; pagination: PaginationMeta }> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();

  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch code reviews");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeReviewListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError("Unexpected response shape from GET /code-reviews", response.status);
  }

  return parsed.data.data;
}

export async function fetchCodeReviewDetail(
  repositoryId: string,
  reviewId: string,
  signal?: AbortSignal,
): Promise<CodeReviewDetailPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch code review detail");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeReviewDetailResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /code-reviews/:reviewId",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function cancelCodeReview(
  repositoryId: string,
  reviewId: string,
): Promise<CodeReviewSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}/cancel`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to cancel code review");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = codeReviewResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from POST /code-reviews/:reviewId/cancel",
      response.status,
    );
  }

  return parsed.data.data.review;
}

export async function fetchReviewFindings(
  repositoryId: string,
  reviewId: string,
  query: Partial<ReviewFindingsQuery> = {},
  signal?: AbortSignal,
): Promise<{ items: ReviewFindingItem[]; pagination: PaginationMeta }> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.severity) params.set("severity", query.severity);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  const qs = params.toString();

  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}/findings${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch review findings");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = reviewFindingsListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /code-reviews/:reviewId/findings",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function updateReviewFindingStatus(
  repositoryId: string,
  reviewId: string,
  findingId: string,
  status: ReviewFindingStatus,
): Promise<ReviewFindingItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}/findings/${encodeURIComponent(findingId)}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ status }),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to update review finding status");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = reviewFindingUpdateResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from PATCH /code-reviews/:reviewId/findings/:findingId/status",
      response.status,
    );
  }

  return parsed.data.data.finding;
}

export async function fetchReviewRecommendations(
  repositoryId: string,
  reviewId: string,
  query: Partial<ReviewRecommendationsQuery> = {},
  signal?: AbortSignal,
): Promise<{ items: RefactoringRecommendationItem[]; pagination: PaginationMeta }> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();

  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}/recommendations${qs ? `?${qs}` : ""}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch refactoring recommendations");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = refactoringRecommendationsListResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /code-reviews/:reviewId/recommendations",
      response.status,
    );
  }

  return parsed.data.data;
}

export async function generateReviewPatch(
  repositoryId: string,
  reviewId: string,
  input: GeneratePatchInput,
): Promise<ProposedPatchItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/code-reviews/${encodeURIComponent(reviewId)}/patches`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to generate proposed patch");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = proposedPatchResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from POST /code-reviews/:reviewId/patches",
      response.status,
    );
  }

  return parsed.data.data.patch;
}

export async function fetchProposedPatchDetail(
  repositoryId: string,
  patchId: string,
  signal?: AbortSignal,
): Promise<ProposedPatchItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/patches/${encodeURIComponent(patchId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to fetch proposed patch");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = proposedPatchResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from GET /patches/:patchId",
      response.status,
    );
  }

  return parsed.data.data.patch;
}

export async function validateProposedPatch(
  repositoryId: string,
  patchId: string,
): Promise<ProposedPatchItem> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/patches/${encodeURIComponent(patchId)}/validate`,
    {
      method: "POST",
      headers: { Accept: "application/json" },
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to validate proposed patch");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = proposedPatchResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from POST /patches/:patchId/validate",
      response.status,
    );
  }

  return parsed.data.data.patch;
}

export async function runRepositoryChangeImpactAnalysis(
  repositoryId: string,
  input: ChangeImpactInput,
  signal?: AbortSignal,
): Promise<ChangeImpactAnalysisPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/impact-analysis`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
      signal,
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to run change impact analysis");
  }

  const rawBody: unknown = await response.json().catch(() => null);
  const parsed = changeImpactAnalysisResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ApiClientError(
      "Unexpected response shape from POST /impact-analysis",
      response.status,
    );
  }

  return parsed.data.data;
}

function buildAnalyticsQueryString(query: Partial<AnalyticsFilterQuery> = {}): string {
  const params = new URLSearchParams();
  if (query.repositoryId) params.set("repositoryId", query.repositoryId);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.interval) params.set("interval", query.interval);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export async function fetchGlobalAnalyticsOverview(
  signal?: AbortSignal,
): Promise<GlobalAnalyticsOverviewPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/overview`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load global overview");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = globalAnalyticsOverviewResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/overview response", response.status);
  return parsed.data.data;
}

export async function fetchRepositoryHealthList(
  signal?: AbortSignal,
): Promise<RepositoryHealthScore[]> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/repository-health`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load repository health scores");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = repositoryHealthListResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/repository-health response", response.status);
  return parsed.data.data.items;
}

export async function fetchGlobalAnalyticsActivity(
  limit = 20,
  signal?: AbortSignal,
): Promise<AnalyticsActivityItem[]> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/activity?limit=${limit}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load analytics activity");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = analyticsActivityResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/activity response", response.status);
  return parsed.data.data.items;
}

export async function fetchRepositoryAnalytics(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryAnalyticsPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/analytics`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load repository analytics");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = repositoryAnalyticsResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /repositories/:id/analytics response", response.status);
  return parsed.data.data;
}

export async function fetchRepositoryAnalyticsHistory(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<RepositoryAnalyticsHistoryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/analytics/history`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load repository run history");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = repositoryAnalyticsHistoryResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError(
      "Invalid GET /repositories/:id/analytics/history response",
      response.status,
    );
  return parsed.data.data;
}

export async function fetchSecurityAnalyticsSummary(
  query: Partial<AnalyticsFilterQuery> = {},
  signal?: AbortSignal,
): Promise<SecurityAnalyticsSummaryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/security/summary${buildAnalyticsQueryString(query)}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load security analytics summary");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = securityAnalyticsSummaryResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/security/summary response", response.status);
  return parsed.data.data;
}

export async function fetchSecurityAnalyticsTrends(
  query: Partial<AnalyticsFilterQuery> = {},
  signal?: AbortSignal,
): Promise<SecurityAnalyticsTrendsPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/security/trends${buildAnalyticsQueryString(query)}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load security analytics trends");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = securityAnalyticsTrendsResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/security/trends response", response.status);
  return parsed.data.data;
}

export async function fetchSecurityAnalyticsFindings(
  query: Partial<SecurityAnalyticsFindingsQuery> = {},
  signal?: AbortSignal,
): Promise<{ items: CrossRepoSecurityFindingRow[]; pagination: PaginationMeta }> {
  const params = new URLSearchParams();
  if (query.repositoryId) params.set("repositoryId", query.repositoryId);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.severity) params.set("severity", query.severity);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.search) params.set("search", query.search);
  if (query.sortBy) params.set("sortBy", query.sortBy);
  if (query.sortOrder) params.set("sortOrder", query.sortOrder);
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  const qs = params.toString();

  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/security/findings${qs ? `?${qs}` : ""}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load cross-repo security findings");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = securityAnalyticsFindingsResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /analytics/security/findings response", response.status);
  return parsed.data.data;
}

export async function fetchCodeReviewAnalyticsSummary(
  query: Partial<AnalyticsFilterQuery> = {},
  signal?: AbortSignal,
): Promise<CodeReviewAnalyticsSummaryPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/code-reviews/summary${buildAnalyticsQueryString(query)}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load code review analytics summary");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = codeReviewAnalyticsSummaryResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError(
      "Invalid GET /analytics/code-reviews/summary response",
      response.status,
    );
  return parsed.data.data;
}

export async function fetchCodeReviewAnalyticsTrends(
  query: Partial<AnalyticsFilterQuery> = {},
  signal?: AbortSignal,
): Promise<CodeReviewAnalyticsTrendsPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/analytics/code-reviews/trends${buildAnalyticsQueryString(query)}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load code review trends");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = codeReviewAnalyticsTrendsResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError(
      "Invalid GET /analytics/code-reviews/trends response",
      response.status,
    );
  return parsed.data.data;
}

export async function downloadGeneratedReport(
  input: GenerateReportInput,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/reports/generate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
    true,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response, "Failed to generate report");
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/i.exec(disposition);
  const fallbackExt = input.format.toLowerCase();
  const filename =
    match?.[1] ??
    `reposentinel-${input.reportType.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.${fallbackExt}`;

  return { blob, filename };
}

export async function fetchGitHubOverview(signal?: AbortSignal): Promise<GitHubOverviewPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/github/overview`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load GitHub overview");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubOverviewResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /github/overview response", response.status);
  return parsed.data.data;
}

export async function startGitHubOAuth(
  redirectPath = "/settings",
): Promise<{ authorizeUrl: string }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/github/oauth/start`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ redirectPath }),
    },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to initiate GitHub OAuth");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubOAuthStartResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid POST /github/oauth/start response", response.status);
  return parsed.data.data;
}

export async function completeGitHubOAuthCallback(input: {
  code: string;
  state: string;
}): Promise<{ connection: GitHubConnectionSummary; redirectPath: string }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/github/oauth/callback`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
    },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to complete GitHub OAuth callback");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubOAuthCallbackResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid POST /github/oauth/callback response", response.status);
  return parsed.data.data;
}

export async function disconnectGitHubAccount(): Promise<{ disconnected: boolean }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/github/connection`,
    { method: "DELETE", headers: { Accept: "application/json" } },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to disconnect GitHub account");
  const raw = (await response.json().catch(() => null)) as {
    data?: { disconnected?: boolean };
  } | null;
  return { disconnected: Boolean(raw?.data?.disconnected) };
}

export async function fetchAccessibleGitHubRepositories(
  page = 1,
  limit = 20,
  signal?: AbortSignal,
): Promise<{ items: GitHubAccessibleRepoItem[]; page: number; limit: number; hasMore: boolean }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/github/accessible-repositories?page=${page}&limit=${limit}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load accessible GitHub repositories");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubAccessibleReposResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError(
      "Invalid GET /github/accessible-repositories response",
      response.status,
    );
  return parsed.data.data;
}

export async function fetchRepositoryGitHubLink(
  repositoryId: string,
  signal?: AbortSignal,
): Promise<GitHubRepoLinkSummary | null> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to load repository GitHub integration");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubRepoLinkResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /repositories/:id/github response", response.status);
  return parsed.data.data.link;
}

export async function connectRepositoryToGitHub(
  repositoryId: string,
  input: { githubOwner: string; githubRepo: string; installationId?: number },
): Promise<GitHubRepoLinkSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/connect`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
    },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to connect GitHub repository");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubRepoLinkResponseSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.data.link)
    throw new ApiClientError(
      "Invalid POST /repositories/:id/github/connect response",
      response.status,
    );
  return parsed.data.data.link;
}

export async function syncRepositoryGitHubMetadata(
  repositoryId: string,
  reingest = false,
): Promise<GitHubRepoLinkSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/sync`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ reingest }),
    },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to sync GitHub repository");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubRepoLinkResponseSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.data.link)
    throw new ApiClientError(
      "Invalid POST /repositories/:id/github/sync response",
      response.status,
    );
  return parsed.data.data.link;
}

export async function updateRepositoryGitHubAutomation(
  repositoryId: string,
  input: Partial<GitHubAutomationPolicy>,
): Promise<GitHubRepoLinkSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/automation`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
    },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to update GitHub automation policy");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubRepoLinkResponseSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.data.link)
    throw new ApiClientError(
      "Invalid PATCH /repositories/:id/github/automation response",
      response.status,
    );
  return parsed.data.data.link;
}

export async function disconnectRepositoryGitHub(
  repositoryId: string,
): Promise<{ disconnected: boolean }> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github`,
    { method: "DELETE", headers: { Accept: "application/json" } },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to disconnect GitHub link");
  const raw = (await response.json().catch(() => null)) as {
    data?: { disconnected?: boolean };
  } | null;
  return { disconnected: Boolean(raw?.data?.disconnected) };
}

export async function fetchRepositoryPullRequests(
  repositoryId: string,
  options: {
    state?: "open" | "closed" | "all";
    page?: number;
    limit?: number;
    refresh?: boolean;
  } = {},
  signal?: AbortSignal,
): Promise<{
  link: GitHubRepoLinkSummary;
  items: GitHubPullRequestSummary[];
  page: number;
  limit: number;
}> {
  const params = new URLSearchParams();
  if (options.state) params.set("state", options.state);
  if (options.page) params.set("page", String(options.page));
  if (options.limit) params.set("limit", String(options.limit));
  if (options.refresh) params.set("refresh", "true");
  const qs = params.toString();

  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests${qs ? `?${qs}` : ""}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load pull requests");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPullRequestsListResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /pull-requests response", response.status);
  return parsed.data.data;
}

export async function fetchRepositoryPullRequestDetail(
  repositoryId: string,
  prNumber: number,
  refresh = false,
  signal?: AbortSignal,
): Promise<GitHubPullRequestDetailPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests/${prNumber}${refresh ? "?refresh=true" : ""}`,
    { method: "GET", headers: { Accept: "application/json" }, signal },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to load pull request detail");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPullRequestDetailResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid GET /pull-requests/:prNumber response", response.status);
  return parsed.data.data;
}

export async function triggerRepositoryPullRequestAnalysis(
  repositoryId: string,
  prNumber: number,
): Promise<GitHubPrAnalysisSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests/${prNumber}/analyze`,
    { method: "POST", headers: { Accept: "application/json" } },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to trigger PR review");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPrAnalysisResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError(
      "Invalid POST /pull-requests/:prNumber/analyze response",
      response.status,
    );
  return parsed.data.data.analysis;
}

export async function cancelRepositoryPrAnalysis(
  repositoryId: string,
  prNumber: number,
  analysisId: string,
): Promise<GitHubPrAnalysisSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests/${prNumber}/analyses/${encodeURIComponent(analysisId)}/cancel`,
    { method: "POST", headers: { Accept: "application/json" } },
    true,
  );
  if (!response.ok) throw await parseErrorResponse(response, "Failed to cancel PR analysis");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPrAnalysisResponseSchema.safeParse(raw);
  if (!parsed.success)
    throw new ApiClientError("Invalid POST /analyses/:analysisId/cancel response", response.status);
  return parsed.data.data.analysis;
}

export async function fetchRepositoryPrPublishPreview(
  repositoryId: string,
  prNumber: number,
  analysisId: string,
): Promise<GitHubPublishPreviewPayload> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests/${prNumber}/analyses/${encodeURIComponent(analysisId)}/preview`,
    { method: "GET", headers: { Accept: "application/json" } },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to generate PR publish preview");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPublishPreviewResponseSchema.safeParse(raw);
  if (!parsed.success) throw new ApiClientError("Invalid GET /preview response", response.status);
  return parsed.data.data.preview;
}

export async function publishRepositoryPrAnalysis(
  repositoryId: string,
  prNumber: number,
  analysisId: string,
  selectedFindingIds?: string[],
): Promise<GitHubPrAnalysisSummary> {
  const response = await fetchWithAuthRefresh(
    `${getApiBaseUrl()}/repositories/${encodeURIComponent(repositoryId)}/github/pull-requests/${prNumber}/analyses/${encodeURIComponent(analysisId)}/publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        confirmPublish: true,
        selectedFindingIds,
      }),
    },
    true,
  );
  if (!response.ok)
    throw await parseErrorResponse(response, "Failed to publish PR review to GitHub");
  const raw: unknown = await response.json().catch(() => null);
  const parsed = githubPrAnalysisResponseSchema.safeParse(raw);
  if (!parsed.success) throw new ApiClientError("Invalid POST /publish response", response.status);
  return parsed.data.data.analysis;
}
