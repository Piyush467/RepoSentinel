import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { createBullMqConnection } from "./connection.js";

export interface GitHubPrAnalysisJobPayload {
  analysisId: string;
  repositoryId: string;
  repoLinkId: string;
  pullRequestId: string;
  prNumber: number;
  headSha: string;
  ownerId: string;
}

export const GITHUB_PR_QUEUE_NAME = env.GITHUB_PR_QUEUE_NAME;

let queueInstance: Queue<GitHubPrAnalysisJobPayload> | null = null;
let queueConnection: ReturnType<typeof createBullMqConnection> | null = null;

export function getGitHubPrReviewQueue(): Queue<GitHubPrAnalysisJobPayload> {
  if (!queueInstance) {
    queueConnection = createBullMqConnection("github-pr-review-queue");
    queueInstance = new Queue<GitHubPrAnalysisJobPayload>(GITHUB_PR_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        backoff: {
          type: "exponential",
          delay: 4000,
        },
      },
    });
  }

  return queueInstance;
}

export async function enqueueGitHubPrAnalysisJob(
  payload: GitHubPrAnalysisJobPayload,
): Promise<string> {
  const queue = getGitHubPrReviewQueue();
  const job = await queue.add("analyze-pull-request", payload, {
    jobId: payload.analysisId,
    attempts: 2,
  });

  return job.id ?? payload.analysisId;
}

export async function removeQueuedGitHubPrJobs(repositoryId: string): Promise<void> {
  if (!queueInstance) return;
  const waitingJobs = await queueInstance.getJobs(["waiting", "delayed"]);
  for (const job of waitingJobs) {
    if (job.data?.repositoryId === repositoryId) {
      await job.remove().catch(() => undefined);
    }
  }
}

export async function closeGitHubPrReviewQueue(): Promise<void> {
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
