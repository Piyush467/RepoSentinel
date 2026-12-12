import { Queue } from "bullmq";
import { env } from "../config/env.js";
import type { RagIndexingJobPayload } from "../services/rag/index.js";
import { createBullMqConnection } from "./connection.js";

export const RAG_QUEUE_NAME = env.RAG_QUEUE_NAME;

let queueInstance: Queue<RagIndexingJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getRagIndexingQueue(): Queue<RagIndexingJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("rag-indexing-queue");
    queueInstance = new Queue<RagIndexingJobPayload>(RAG_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        backoff: {
          type: "exponential",
          delay: 3000,
        },
      },
    });
  }

  return queueInstance;
}

export async function enqueueRagIndexingJob(payload: RagIndexingJobPayload): Promise<string> {
  const queue = getRagIndexingQueue();
  const job = await queue.add("index-repository", payload, {
    jobId: payload.runId,
    attempts: 2,
  });

  return job.id ?? payload.runId;
}

export async function removeQueuedRagIndexingJobs(repositoryId: string): Promise<void> {
  if (!queueInstance) return;
  const waitingJobs = await queueInstance.getJobs(["waiting", "delayed"]);
  for (const job of waitingJobs) {
    if (job.data?.repositoryId === repositoryId) {
      await job.remove().catch(() => undefined);
    }
  }
}

export async function closeRagIndexingQueue(): Promise<void> {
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
