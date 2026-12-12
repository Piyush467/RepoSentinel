import { Queue } from "bullmq";
import { env } from "../config/env.js";
import type { CodeIntelligenceJobPayload } from "../services/code-intelligence/index.js";
import { createBullMqConnection } from "./connection.js";

export const CODE_INTELLIGENCE_QUEUE_NAME = env.CODE_INTELLIGENCE_QUEUE_NAME;

let queueInstance: Queue<CodeIntelligenceJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getCodeIntelligenceQueue(): Queue<CodeIntelligenceJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("code-intelligence-queue");
    queueInstance = new Queue<CodeIntelligenceJobPayload>(CODE_INTELLIGENCE_QUEUE_NAME, {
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

export async function enqueueCodeIntelligenceJob(
  payload: CodeIntelligenceJobPayload,
): Promise<string> {
  const queue = getCodeIntelligenceQueue();
  const job = await queue.add("analyze-repository", payload, {
    jobId: payload.runId,
    attempts: 2,
  });

  return job.id ?? payload.runId;
}

export async function removeQueuedCodeIntelligenceJobs(repositoryId: string): Promise<void> {
  if (!queueInstance) return;
  const waitingJobs = await queueInstance.getJobs(["waiting", "delayed"]);
  for (const job of waitingJobs) {
    if (job.data?.repositoryId === repositoryId) {
      await job.remove().catch(() => undefined);
    }
  }
}

export async function closeCodeIntelligenceQueue(): Promise<void> {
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
