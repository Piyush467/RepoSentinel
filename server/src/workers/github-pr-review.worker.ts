import { Worker } from "bullmq";
import { env } from "../config/env.js";
import { createBullMqConnection } from "../queues/connection.js";
import {
  GITHUB_PR_QUEUE_NAME,
  type GitHubPrAnalysisJobPayload,
} from "../queues/github-pr-review.queue.js";
import { processPullRequestAnalysisJob } from "../services/github/index.js";
import { logger } from "../utils/logger.js";

export interface GitHubPrReviewWorkerHandle {
  worker: Worker<GitHubPrAnalysisJobPayload>;
  close: () => Promise<void>;
}

export function createGitHubPrReviewWorker(): GitHubPrReviewWorkerHandle {
  const connection = createBullMqConnection("github-pr-review-worker");

  const worker = new Worker<GitHubPrAnalysisJobPayload>(
    GITHUB_PR_QUEUE_NAME,
    async (job) => {
      logger.info("Processing GitHub PR review job", {
        bullJobId: job.id,
        analysisId: job.data.analysisId,
        repositoryId: job.data.repositoryId,
        prNumber: job.data.prNumber,
      });

      await processPullRequestAnalysisJob(job.data);
    },
    {
      connection,
      concurrency: env.GITHUB_PR_WORKER_CONCURRENCY,
    },
  );

  worker.on("failed", (job, err) => {
    logger.error("GitHub PR review worker job failed", {
      bullJobId: job?.id,
      analysisId: job?.data?.analysisId,
      error: err.message,
    });
  });

  const close = async (): Promise<void> => {
    await worker.close();
    await connection.quit().catch(() => {
      connection.disconnect();
    });
  };

  return { worker, close };
}
