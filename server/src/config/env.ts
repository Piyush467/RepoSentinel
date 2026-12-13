import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MONOREPO_ROOT = path.resolve(__dirname, "../../..");

// Load root monorepo .env first, then allow package-local .env overrides if present.
const candidateEnvPaths = [
  path.resolve(MONOREPO_ROOT, ".env"),
  path.resolve(process.cwd(), ".env"),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

const optionalUrlSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().url().optional(),
);

function createBooleanFlagSchema(defaultValue: boolean) {
  return z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "false" || normalized === "0" || normalized === "no") return false;
      if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
    }
    return undefined;
  }, z.boolean().default(defaultValue));
}

const optionalTrimmedStringSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.trim() : value),
  z.string().optional().default(""),
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CLIENT_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default("15m"),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(4).max(14).default(12),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900_000),
  AUTH_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(20),
  REDIS_URL: z.string().min(1, "REDIS_URL is required").default("redis://localhost:6379"),
  QDRANT_URL: z.string().url().default("http://localhost:6333"),
  REPOSITORY_STORAGE_PATH: z.string().min(1).default("./storage/repositories"),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().min(1).max(200).default(25),
  MAX_ARCHIVE_EXTRACTED_SIZE_MB: z.coerce.number().int().min(1).max(500).default(100),
  MAX_ARCHIVE_FILE_COUNT: z.coerce.number().int().min(1).max(50_000).default(5000),
  MAX_SINGLE_FILE_SIZE_MB: z.coerce.number().int().min(1).max(20).default(2),
  GITHUB_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
  INGESTION_QUEUE_NAME: z.string().min(1).default("repository-ingestion"),
  INGESTION_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  CODE_INTELLIGENCE_QUEUE_NAME: z.string().min(1).default("code-intelligence"),
  CODE_INTELLIGENCE_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  SECURITY_ANALYSIS_QUEUE_NAME: z.string().min(1).default("security-analysis"),
  SECURITY_ANALYSIS_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  SEMGREP_BIN: z.string().min(1).default("semgrep"),
  SEMGREP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300_000).default(60_000),
  SEMGREP_MAX_OUTPUT_MB: z.coerce.number().int().min(1).max(64).default(16),
  OSV_API_URL: z.string().url().default("https://api.osv.dev/v1"),
  OSV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(15_000),
  OSV_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(100),
  EMBEDDING_PROVIDER: z.enum(["local"]).default("local"),
  EMBEDDING_MODEL: z.string().min(1).default("Xenova/all-MiniLM-L6-v2"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(32).max(4096).default(384),
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(64).default(8),
  EMBEDDING_CACHE_DIR: z.string().min(1).default("./storage/models"),
  QDRANT_COLLECTION_NAME: z.string().min(1).default("reposentinel_chunks"),
  RAG_QUEUE_NAME: z.string().min(1).default("rag-indexing"),
  RAG_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  RAG_MAX_CHUNK_CHARS: z.coerce.number().int().min(400).max(8000).default(1800),
  RAG_CHUNK_OVERLAP_LINES: z.coerce.number().int().min(0).max(30).default(5),
  RAG_MIN_RELEVANCE_SCORE: z.coerce.number().min(0).max(1).default(0.2),
  START_EMBEDDED_WORKER: createBooleanFlagSchema(true),
  AI_PRIMARY_PROVIDER: z.enum(["gemini", "ollama"]).default("gemini"),
  AI_FALLBACK_PROVIDER: z.enum(["gemini", "ollama"]).default("ollama"),
  AI_FALLBACK_ENABLED: createBooleanFlagSchema(true),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  AI_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(100).max(10_000).default(500),
  GEMINI_API_KEY: optionalTrimmedStringSchema,
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  OLLAMA_ENABLED: createBooleanFlagSchema(false),
  OLLAMA_BASE_URL: optionalUrlSchema.default("http://localhost:11434"),
  OLLAMA_MODEL: z.string().trim().min(1).default("qwen2.5-coder:7b"),
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(1000).max(180_000).default(45_000),
  ASSISTANT_MAX_CONTEXT_CHARS: z.coerce.number().int().min(2000).max(40_000).default(14_000),
  ASSISTANT_MAX_HISTORY_TURNS: z.coerce.number().int().min(0).max(20).default(6),
  ASSISTANT_MAX_RETRIEVAL_ATTEMPTS: z.coerce.number().int().min(1).max(4).default(2),
  ASSISTANT_MAX_EVIDENCE_ITEMS: z.coerce.number().int().min(4).max(30).default(14),
  CODE_REVIEW_QUEUE_NAME: z.string().min(1).default("code-review"),
  CODE_REVIEW_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  CODE_REVIEW_MAX_FILES: z.coerce.number().int().min(1).max(30).default(12),
  CODE_REVIEW_BATCH_SIZE: z.coerce.number().int().min(1).max(6).default(3),
  GITHUB_APP_ID: optionalTrimmedStringSchema,
  GITHUB_APP_SLUG: optionalTrimmedStringSchema,
  GITHUB_APP_PRIVATE_KEY: optionalTrimmedStringSchema,
  GITHUB_CLIENT_ID: optionalTrimmedStringSchema,
  GITHUB_CLIENT_SECRET: optionalTrimmedStringSchema,
  GITHUB_OAUTH_REDIRECT_URI: optionalUrlSchema,
  GITHUB_WEBHOOK_SECRET: optionalTrimmedStringSchema,
  GITHUB_TOKEN_ENCRYPTION_KEY: optionalTrimmedStringSchema,
  GITHUB_TOKEN_ENCRYPTION_PREVIOUS_KEYS: optionalTrimmedStringSchema,
  GITHUB_TOKEN_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  GITHUB_PR_QUEUE_NAME: z.string().min(1).default("github-pr-review"),
  GITHUB_PR_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(2).default(1),
  GITHUB_PR_MAX_FILES: z.coerce.number().int().min(1).max(50).default(25),
  GITHUB_PR_MAX_PATCH_CHARS: z.coerce.number().int().min(1000).max(40000).default(12000),
  GITHUB_MAX_RESPONSE_BYTES: z.coerce.number().int().min(65536).max(10485760).default(2097152),
});

function resolveStorageRoot(configuredPath: string): string {
  const resolved = path.isAbsolute(configuredPath)
    ? path.resolve(configuredPath)
    : path.resolve(MONOREPO_ROOT, configuredPath);

  const forbiddenSourceRoots = [
    path.resolve(MONOREPO_ROOT, "server/src"),
    path.resolve(MONOREPO_ROOT, "client/src"),
    path.resolve(MONOREPO_ROOT, "packages/shared/src"),
  ];

  for (const forbidden of forbiddenSourceRoots) {
    if (resolved === forbidden || resolved.startsWith(`${forbidden}${path.sep}`)) {
      throw new Error(
        `REPOSITORY_STORAGE_PATH must be outside application source directories (${resolved})`,
      );
    }
  }

  return resolved;
}

export function parseEnvironment(rawEnv: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formattedIssues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");

    throw new Error(
      `Invalid environment configuration. Check your .env file against .env.example:\n${formattedIssues}`,
    );
  }

  if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_SECRET.startsWith("replace-with-")) {
    throw new Error("JWT_SECRET must not use the placeholder value in production");
  }

  return {
    ...parsed.data,
    REPOSITORY_STORAGE_PATH: resolveStorageRoot(parsed.data.REPOSITORY_STORAGE_PATH),
    EMBEDDING_CACHE_DIR: resolveStorageRoot(parsed.data.EMBEDDING_CACHE_DIR),
  };
}

export const env = parseEnvironment();
export type EnvConfig = typeof env;
