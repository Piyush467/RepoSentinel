import { connectDatabase, disconnectDatabase, env } from "./config/index.js";
import { closeCodeIntelligenceQueue } from "./queues/code-intelligence.queue.js";
import { closeCodeReviewQueue } from "./queues/code-review.queue.js";
import { closeGitHubPrReviewQueue } from "./queues/github-pr-review.queue.js";
import { closeRagIndexingQueue } from "./queues/rag-indexing.queue.js";
import { closeRepositoryIngestionQueue } from "./queues/repository-ingestion.queue.js";
import { closeSecurityAnalysisQueue } from "./queues/security-analysis.queue.js";
import { ensureStorageDirectories } from "./services/repository-ingestion/index.js";
import { logger } from "./utils/logger.js";
import { createCodeIntelligenceWorker } from "./workers/code-intelligence.worker.js";
import { createCodeReviewWorker } from "./workers/code-review.worker.js";
import { createGitHubPrReviewWorker } from "./workers/github-pr-review.worker.js";
import { createRagIndexingWorker } from "./workers/rag-indexing.worker.js";
import { createRepositoryIngestionWorker } from "./workers/repository-ingestion.worker.js";
import { createSecurityAnalysisWorker } from "./workers/security-analysis.worker.js";

async function startStandaloneWorker(): Promise<void> {
  await ensureStorageDirectories();
  await connectDatabase();
  logger.info("PostgreSQL connection established for standalone workers");

  const ingestionWorker = createRepositoryIngestionWorker();
  const codeIntelWorker = createCodeIntelligenceWorker();
  const securityWorker = createSecurityAnalysisWorker();
  const ragWorker = createRagIndexingWorker();
  const codeReviewWorker = createCodeReviewWorker();
  const githubPrWorker = createGitHubPrReviewWorker();
  logger.info("RepoSentinel standalone workers started", {
    ingestionConcurrency: env.INGESTION_WORKER_CONCURRENCY,
    codeIntelligenceConcurrency: env.CODE_INTELLIGENCE_WORKER_CONCURRENCY,
    securityAnalysisConcurrency: env.SECURITY_ANALYSIS_WORKER_CONCURRENCY,
    ragConcurrency: env.RAG_WORKER_CONCURRENCY,
    codeReviewConcurrency: env.CODE_REVIEW_WORKER_CONCURRENCY,
    githubPrConcurrency: env.GITHUB_PR_WORKER_CONCURRENCY,
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Worker received ${signal}, shutting down gracefully...`);
    try {
      await ingestionWorker.close();
      await codeIntelWorker.close();
      await securityWorker.close();
      await ragWorker.close();
      await codeReviewWorker.close();
      await githubPrWorker.close();
      await closeRepositoryIngestionQueue();
      await closeCodeIntelligenceQueue();
      await closeSecurityAnalysisQueue();
      await closeRagIndexingQueue();
      await closeCodeReviewQueue();
      await closeGitHubPrReviewQueue();
      await disconnectDatabase();
      logger.info("Workers shut down cleanly");
      process.exit(0);
    } catch (error) {
      logger.error("Error shutting down workers", {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

void startStandaloneWorker();
