import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { CODE_INTELLIGENCE_QUEUE_NAME } from "../queues/code-intelligence.queue.js";
import { createBullMqConnection } from "../queues/connection.js";
import {
  processCodeIntelligenceJob,
  type CodeIntelligenceJobPayload,
} from "../services/code-intelligence/index.js";
import { logger } from "../utils/logger.js";

export interface CodeIntelligenceWorkerHandle {
  worker: Worker<CodeIntelligenceJobPayload>;
  close: () => Promise<void>;
}

export function createCodeIntelligenceWorker(
  options: {
    concurrency?: number;
    queueName?: string;
  } = {},
): CodeIntelligenceWorkerHandle {
  const connection = createBullMqConnection("code-intelligence-worker");
  const queueName = options.queueName ?? CODE_INTELLIGENCE_QUEUE_NAME;
  const concurrency = options.concurrency ?? env.CODE_INTELLIGENCE_WORKER_CONCURRENCY;

  const worker = new Worker<CodeIntelligenceJobPayload>(
    queueName,
    async (job: Job<CodeIntelligenceJobPayload>) => {
      await processCodeIntelligenceJob(job.data);
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("BullMQ code intelligence job completed", {
      bullJobId: job.id,
      repositoryId: job.data.repositoryId,
      runId: job.data.runId,
    });
  });

  worker.on("failed", (job, err) => {
    logger.warn("BullMQ code intelligence job failed", {
      bullJobId: job?.id,
      repositoryId: job?.data.repositoryId,
      runId: job?.data.runId,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("BullMQ code intelligence worker error", {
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
