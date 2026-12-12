import { Queue } from "bullmq";
import { env } from "../config/env.js";
import type { SecurityScanJobPayload } from "../services/security-analysis/index.js";
import { createBullMqConnection } from "./connection.js";

export const SECURITY_ANALYSIS_QUEUE_NAME = env.SECURITY_ANALYSIS_QUEUE_NAME;

let queueInstance: Queue<SecurityScanJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getSecurityAnalysisQueue(): Queue<SecurityScanJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("security-analysis-queue");
    queueInstance = new Queue<SecurityScanJobPayload>(SECURITY_ANALYSIS_QUEUE_NAME, {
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

export async function enqueueSecurityScanJob(payload: SecurityScanJobPayload): Promise<string> {
  const queue = getSecurityAnalysisQueue();
  const job = await queue.add("scan-repository", payload, {
    jobId: payload.scanId,
    attempts: 2,
  });

  return job.id ?? payload.scanId;
}

export async function removeQueuedSecurityScanJobs(repositoryId: string): Promise<void> {
  if (!queueInstance) return;
  const waitingJobs = await queueInstance.getJobs(["waiting", "delayed"]);
  for (const job of waitingJobs) {
    if (job.data?.repositoryId === repositoryId) {
      await job.remove().catch(() => undefined);
    }
  }
}

export async function closeSecurityAnalysisQueue(): Promise<void> {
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
