import { Queue } from "bullmq";
import { env } from "../config/env.js";
import type { RepositoryIngestionJobPayload } from "../services/repository-ingestion/index.js";
import { createBullMqConnection } from "./connection.js";

export const REPOSITORY_INGESTION_QUEUE_NAME = env.INGESTION_QUEUE_NAME;

let queueInstance: Queue<RepositoryIngestionJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getRepositoryIngestionQueue(): Queue<RepositoryIngestionJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("queue");
    queueInstance = new Queue<RepositoryIngestionJobPayload>(REPOSITORY_INGESTION_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
      },
    });
  }

  return queueInstance;
}

export async function enqueueRepositoryIngestionJob(
  payload: RepositoryIngestionJobPayload,
): Promise<string> {
  const queue = getRepositoryIngestionQueue();
  const job = await queue.add(`ingest-${payload.sourceType.toLowerCase()}`, payload, {
    jobId: payload.jobId,
    attempts: payload.sourceType === "GITHUB" ? 2 : 1,
  });

  return job.id ?? payload.jobId;
}

export async function closeRepositoryIngestionQueue(): Promise<void> {
  if (queueInstance) {
    await queueInstance.close();
    queueInstance = null;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => {
      queueConnection?.disconnect();
    });
    queueConnection = null;
  }
}
