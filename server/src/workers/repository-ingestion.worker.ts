import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { createBullMqConnection } from "../queues/connection.js";
import { REPOSITORY_INGESTION_QUEUE_NAME } from "../queues/repository-ingestion.queue.js";
import {
  processRepositoryIngestionJob,
  type IngestionProcessorDependencies,
  type RepositoryIngestionJobPayload,
} from "../services/repository-ingestion/index.js";
import { logger } from "../utils/logger.js";

export interface RepositoryWorkerHandle {
  worker: Worker<RepositoryIngestionJobPayload>;
  close: () => Promise<void>;
}

export function createRepositoryIngestionWorker(
  options: {
    concurrency?: number;
    queueName?: string;
    processorDeps?: IngestionProcessorDependencies;
  } = {},
): RepositoryWorkerHandle {
  const connection = createBullMqConnection("worker");
  const queueName = options.queueName ?? REPOSITORY_INGESTION_QUEUE_NAME;
  const concurrency = options.concurrency ?? env.INGESTION_WORKER_CONCURRENCY;

  const worker = new Worker<RepositoryIngestionJobPayload>(
    queueName,
    async (job: Job<RepositoryIngestionJobPayload>) => {
      await processRepositoryIngestionJob(job.data, options.processorDeps);
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("BullMQ repository ingestion job completed", {
      bullJobId: job.id,
      repositoryId: job.data.repositoryId,
    });
  });

  worker.on("failed", (job, err) => {
    logger.warn("BullMQ repository ingestion job failed", {
      bullJobId: job?.id,
      repositoryId: job?.data.repositoryId,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("BullMQ repository worker error", {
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
