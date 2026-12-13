import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase, env } from "./config/index.js";
import { closeCodeIntelligenceQueue } from "./queues/code-intelligence.queue.js";
import { closeCodeReviewQueue } from "./queues/code-review.queue.js";
import { closeGitHubPrReviewQueue } from "./queues/github-pr-review.queue.js";
import { closeRagIndexingQueue } from "./queues/rag-indexing.queue.js";
import { closeRepositoryIngestionQueue } from "./queues/repository-ingestion.queue.js";
import { closeSecurityAnalysisQueue } from "./queues/security-analysis.queue.js";
import { ensureStorageDirectories } from "./services/repository-ingestion/index.js";
import { logger } from "./utils/logger.js";
import {
  createCodeIntelligenceWorker,
  type CodeIntelligenceWorkerHandle,
} from "./workers/code-intelligence.worker.js";
import {
  createCodeReviewWorker,
  type CodeReviewWorkerHandle,
} from "./workers/code-review.worker.js";
import {
  createGitHubPrReviewWorker,
  type GitHubPrReviewWorkerHandle,
} from "./workers/github-pr-review.worker.js";
import {
  createRagIndexingWorker,
  type RagIndexingWorkerHandle,
} from "./workers/rag-indexing.worker.js";
import {
  createRepositoryIngestionWorker,
  type RepositoryWorkerHandle,
} from "./workers/repository-ingestion.worker.js";
import {
  createSecurityAnalysisWorker,
  type SecurityAnalysisWorkerHandle,
} from "./workers/security-analysis.worker.js";

async function startServer(): Promise<void> {
  await ensureStorageDirectories();

  const app = createApp();

  try {
    await connectDatabase();
    logger.info("PostgreSQL connection established");
  } catch (error) {
    logger.warn("Initial PostgreSQL connection failed; health endpoint will report disconnected", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  let ingestionWorker: RepositoryWorkerHandle | null = null;
  let codeIntelWorker: CodeIntelligenceWorkerHandle | null = null;
  let securityWorker: SecurityAnalysisWorkerHandle | null = null;
  let ragWorker: RagIndexingWorkerHandle | null = null;
  let codeReviewWorker: CodeReviewWorkerHandle | null = null;
  let githubPrWorker: GitHubPrReviewWorkerHandle | null = null;

  if (env.START_EMBEDDED_WORKER) {
    ingestionWorker = createRepositoryIngestionWorker();
    codeIntelWorker = createCodeIntelligenceWorker();
    securityWorker = createSecurityAnalysisWorker();
    ragWorker = createRagIndexingWorker();
    codeReviewWorker = createCodeReviewWorker();
    githubPrWorker = createGitHubPrReviewWorker();
    logger.info("Embedded BullMQ workers started", {
      ingestionConcurrency: env.INGESTION_WORKER_CONCURRENCY,
      codeIntelligenceConcurrency: env.CODE_INTELLIGENCE_WORKER_CONCURRENCY,
      securityAnalysisConcurrency: env.SECURITY_ANALYSIS_WORKER_CONCURRENCY,
      ragConcurrency: env.RAG_WORKER_CONCURRENCY,
      codeReviewConcurrency: env.CODE_REVIEW_WORKER_CONCURRENCY,
      githubPrConcurrency: env.GITHUB_PR_WORKER_CONCURRENCY,
    });
  }

  const server = app.listen(env.PORT, () => {
    logger.info(`RepoSentinel API listening on http://localhost:${env.PORT}`, {
      environment: env.NODE_ENV,
      apiPrefix: "/api/v1",
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async (closeError) => {
      if (closeError) {
        logger.error("Error closing HTTP server", { error: closeError.message });
      }
      try {
        if (ingestionWorker) {
          await ingestionWorker.close();
        }
        if (codeIntelWorker) {
          await codeIntelWorker.close();
        }
        if (securityWorker) {
          await securityWorker.close();
        }
        if (ragWorker) {
          await ragWorker.close();
        }
        if (codeReviewWorker) {
          await codeReviewWorker.close();
        }
        if (githubPrWorker) {
          await githubPrWorker.close();
        }
        await closeRepositoryIngestionQueue();
        await closeCodeIntelligenceQueue();
        await closeSecurityAnalysisQueue();
        await closeRagIndexingQueue();
        await closeCodeReviewQueue();
        await closeGitHubPrReviewQueue();
        await disconnectDatabase();
        logger.info("Server, workers, queues, and database connections closed");
      } catch (cleanupError) {
        logger.error("Error during graceful shutdown", {
          error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
        });
      }
      process.exit(closeError ? 1 : 0);
    });
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

void startServer();
