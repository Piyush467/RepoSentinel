import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { createBullMqConnection } from "../queues/connection.js";
import { RAG_QUEUE_NAME } from "../queues/rag-indexing.queue.js";
import {
  processRagIndexingJob,
  type RagIndexingJobPayload,
  type RagIndexingProcessorDeps,
} from "../services/rag/index.js";
import { logger } from "../utils/logger.js";

export interface RagIndexingWorkerHandle {
  worker: Worker<RagIndexingJobPayload>;
  close: () => Promise<void>;
}

export function createRagIndexingWorker(
  options: {
    concurrency?: number;
    queueName?: string;
    processorDeps?: RagIndexingProcessorDeps;
  } = {},
): RagIndexingWorkerHandle {
  const connection = createBullMqConnection("rag-indexing-worker");
  const queueName = options.queueName ?? RAG_QUEUE_NAME;
  const concurrency = options.concurrency ?? env.RAG_WORKER_CONCURRENCY;

  const worker = new Worker<RagIndexingJobPayload>(
    queueName,
    async (job: Job<RagIndexingJobPayload>) => {
      await processRagIndexingJob(job.data, options.processorDeps);
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("BullMQ RAG indexing job completed", {
      bullJobId: job.id,
      repositoryId: job.data.repositoryId,
      runId: job.data.runId,
    });
  });

  worker.on("failed", (job, err) => {
    logger.warn("BullMQ RAG indexing job failed", {
      bullJobId: job?.id,
      repositoryId: job?.data.repositoryId,
      runId: job?.data.runId,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("BullMQ RAG indexing worker error", {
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
