import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { CODE_REVIEW_QUEUE_NAME } from "../queues/code-review.queue.js";
import { createBullMqConnection } from "../queues/connection.js";
import {
  processCodeReviewJob,
  type CodeReviewJobPayload,
  type CodeReviewProcessorDeps,
} from "../services/code-review/index.js";
import { logger } from "../utils/logger.js";

export interface CodeReviewWorkerHandle {
  worker: Worker<CodeReviewJobPayload>;
  close: () => Promise<void>;
}

export function createCodeReviewWorker(
  options: {
    concurrency?: number;
    queueName?: string;
    processorDeps?: CodeReviewProcessorDeps;
  } = {},
): CodeReviewWorkerHandle {
  const connection = createBullMqConnection("code-review-worker");
  const queueName = options.queueName ?? CODE_REVIEW_QUEUE_NAME;
  const concurrency = options.concurrency ?? env.CODE_REVIEW_WORKER_CONCURRENCY;

  const worker = new Worker<CodeReviewJobPayload>(
    queueName,
    async (job: Job<CodeReviewJobPayload>) => {
      await processCodeReviewJob(job.data, options.processorDeps);
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("BullMQ code review job completed", {
      bullJobId: job.id,
      repositoryId: job.data.repositoryId,
      reviewId: job.data.reviewId,
    });
  });

  worker.on("failed", (job, err) => {
    logger.warn("BullMQ code review job failed", {
      bullJobId: job?.id,
      repositoryId: job?.data.repositoryId,
      reviewId: job?.data.reviewId,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("BullMQ code review worker error", {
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
