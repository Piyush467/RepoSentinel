import { Worker, type Job } from "bullmq";
import { env } from "../config/env.js";
import { SECURITY_ANALYSIS_QUEUE_NAME } from "../queues/security-analysis.queue.js";
import { createBullMqConnection } from "../queues/connection.js";
import {
  processSecurityScanJob,
  type SecurityScanJobPayload,
  type SecurityScanProcessorDeps,
} from "../services/security-analysis/index.js";
import { logger } from "../utils/logger.js";

export interface SecurityAnalysisWorkerHandle {
  worker: Worker<SecurityScanJobPayload>;
  close: () => Promise<void>;
}

export function createSecurityAnalysisWorker(
  options: {
    concurrency?: number;
    queueName?: string;
    processorDeps?: SecurityScanProcessorDeps;
  } = {},
): SecurityAnalysisWorkerHandle {
  const connection = createBullMqConnection("security-analysis-worker");
  const queueName = options.queueName ?? SECURITY_ANALYSIS_QUEUE_NAME;
  const concurrency = options.concurrency ?? env.SECURITY_ANALYSIS_WORKER_CONCURRENCY;

  const worker = new Worker<SecurityScanJobPayload>(
    queueName,
    async (job: Job<SecurityScanJobPayload>) => {
      await processSecurityScanJob(job.data, options.processorDeps);
    },
    {
      connection,
      concurrency,
    },
  );

  worker.on("completed", (job) => {
    logger.info("BullMQ security scan job completed", {
      bullJobId: job.id,
      repositoryId: job.data.repositoryId,
      scanId: job.data.scanId,
    });
  });

  worker.on("failed", (job, err) => {
    logger.warn("BullMQ security scan job failed", {
      bullJobId: job?.id,
      repositoryId: job?.data.repositoryId,
      scanId: job?.data.scanId,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("BullMQ security analysis worker error", {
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
