import { Queue } from "bullmq";
import { env } from "../config/env.js";
import type { CodeReviewJobPayload } from "../services/code-review/index.js";
import { createBullMqConnection } from "./connection.js";

export const CODE_REVIEW_QUEUE_NAME = env.CODE_REVIEW_QUEUE_NAME;

let queueInstance: Queue<CodeReviewJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getCodeReviewQueue(): Queue<CodeReviewJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("code-review-queue");
    queueInstance = new Queue<CodeReviewJobPayload>(CODE_REVIEW_QUEUE_NAME, {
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

export async function enqueueCodeReviewJob(payload: CodeReviewJobPayload): Promise<string> {
  const queue = getCodeReviewQueue();
  const job = await queue.add("review-repository", payload, {
    jobId: payload.reviewId,
    attempts: 2,
  });

  return job.id ?? payload.reviewId;
}

export async function removeQueuedCodeReviewJobs(repositoryId: string): Promise<void> {
  if (!queueInstance) return;
  const waitingJobs = await queueInstance.getJobs(["waiting", "delayed"]);
  for (const job of waitingJobs) {
    if (job.data?.repositoryId === repositoryId) {
      await job.remove().catch(() => undefined);
    }
  }
}

export async function closeCodeReviewQueue(): Promise<void> {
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
