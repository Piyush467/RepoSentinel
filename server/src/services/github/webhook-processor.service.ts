import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../config/index.js";
import { AppError } from "../../utils/app-error.js";
import { logger } from "../../utils/logger.js";
import { scrubSensitiveSecrets } from "../ai/index.js";
import type { FetchLike } from "../repository-ingestion/github-importer.service.js";
import { clearInstallationTokenCache } from "./github-oauth.service.js";
import { queuePullRequestAnalysis } from "./github-pr-review.service.js";
import { verifyGitHubWebhookSignature } from "./webhook-verifier.service.js";

const webhookCommonSchema = z.object({
  action: z.string().optional(),
  installation: z
    .object({
      id: z.number().int().positive(),
      account: z
        .object({
          id: z.union([z.number().int(), z.string()]),
          login: z.string(),
          type: z.string().default("User"),
        })
        .optional(),
      target_type: z.string().optional(),
      repository_selection: z.string().optional(),
      permissions: z.record(z.string(), z.string()).optional(),
      events: z.array(z.string()).optional(),
    })
    .optional(),
  repository: z
    .object({
      id: z.union([z.number().int(), z.string()]),
      full_name: z.string().min(1),
      name: z.string().optional(),
      owner: z.object({ login: z.string() }).optional(),
    })
    .optional(),
  repositories_removed: z
    .array(z.object({ id: z.union([z.number().int(), z.string()]), full_name: z.string() }))
    .optional(),
  pull_request: z
    .object({
      id: z.union([z.number().int(), z.string()]),
      number: z.number().int().positive(),
      title: z.string(),
      state: z.enum(["open", "closed"]),
      draft: z.boolean().default(false),
      merged: z.boolean().optional(),
      html_url: z.string().url(),
      user: z.object({ login: z.string() }).nullable().optional(),
      base: z.object({ ref: z.string(), sha: z.string() }),
      head: z.object({ ref: z.string(), sha: z.string() }),
    })
    .optional(),
});

export interface WebhookProcessResult {
  accepted: boolean;
  deliveryId: string;
  event: string;
  action: string | null;
  outcome: "PROCESSED" | "IGNORED" | "DUPLICATE";
  analysisId?: string;
}

export async function processGitHubWebhookEvent(params: {
  rawBody: Buffer;
  signatureHeader: string | undefined;
  eventHeader: string | undefined;
  deliveryIdHeader: string | undefined;
  webhookSecret?: string;
  fetchImpl?: FetchLike;
  skipEnqueue?: boolean;
}): Promise<WebhookProcessResult> {
  const event = params.eventHeader?.trim();
  const deliveryId = params.deliveryIdHeader?.trim();

  if (!event || !deliveryId) {
    throw new AppError({
      message: "Missing required X-GitHub-Event or X-GitHub-Delivery header.",
      statusCode: 400,
      code: "GITHUB_WEBHOOK_HEADERS_MISSING",
    });
  }

  const verification = verifyGitHubWebhookSignature({
    rawBody: params.rawBody,
    signatureHeader: params.signatureHeader,
    secret: params.webhookSecret,
  });

  if (!verification.valid) {
    logger.warn("Rejected GitHub webhook with invalid signature", {
      event,
      deliveryId,
      reason: verification.reason,
    });
    throw new AppError({
      message: verification.reason ?? "Invalid GitHub webhook signature.",
      statusCode: 401,
      code: "GITHUB_WEBHOOK_SIGNATURE_INVALID",
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(params.rawBody.toString("utf8"));
  } catch {
    throw new AppError({
      message: "Webhook body is not valid JSON.",
      statusCode: 400,
      code: "GITHUB_WEBHOOK_INVALID_JSON",
    });
  }

  const parsedPayload = webhookCommonSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    throw new AppError({
      message: "Webhook payload did not match supported schema.",
      statusCode: 400,
      code: "GITHUB_WEBHOOK_PAYLOAD_INVALID",
    });
  }

  const payload = parsedPayload.data;
  const action = payload.action ?? null;
  const installationId = payload.installation?.id ?? null;
  const repositoryFullName = payload.repository?.full_name ?? null;

  // Persist delivery row first for idempotency across retries / concurrent duplicate deliveries
  try {
    await prisma.gitHubWebhookDelivery.create({
      data: {
        deliveryId,
        event,
        action,
        installationId,
        repositoryFullName,
        signatureValid: true,
        status: "RECEIVED",
        payloadSummary: {
          prNumber: payload.pull_request?.number ?? null,
          headSha: payload.pull_request?.head.sha ?? null,
        } as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return {
        accepted: true,
        deliveryId,
        event,
        action,
        outcome: "DUPLICATE",
      };
    }
    throw error;
  }

  try {
    if (event === "ping") {
      await prisma.gitHubWebhookDelivery.update({
        where: { deliveryId },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return { accepted: true, deliveryId, event, action, outcome: "PROCESSED" };
    }

    if (event === "installation" && payload.installation) {
      const inst = payload.installation;
      if (action === "deleted") {
        clearInstallationTokenCache(inst.id);
        await prisma.$transaction(async (tx) => {
          const existingInst = await tx.gitHubInstallation.findUnique({
            where: { installationId: inst.id },
            select: { id: true },
          });
          await tx.gitHubInstallation.updateMany({
            where: { installationId: inst.id },
            data: { deletedAt: new Date() },
          });
          if (existingInst) {
            await tx.gitHubRepoLink.updateMany({
              where: { installationId: existingInst.id },
              data: {
                autoReviewEnabled: false,
                autoPublishEnabled: false,
                syncStatus: "INSTALLATION_DELETED",
              },
            });
          }
        });
      } else if (action === "suspend" || action === "unsuspend" || action === "created") {
        await prisma.gitHubInstallation.upsert({
          where: { installationId: inst.id },
          create: {
            installationId: inst.id,
            accountId: String(inst.account?.id ?? "unknown"),
            accountLogin: inst.account?.login ?? "unknown",
            accountType: inst.account?.type ?? "User",
            targetType: inst.target_type ?? inst.account?.type ?? "User",
            repositorySelection: inst.repository_selection ?? "selected",
            permissions: (inst.permissions ?? {}) as Prisma.InputJsonValue,
            events: (inst.events ?? []) as Prisma.InputJsonValue,
            suspendedAt: action === "suspend" ? new Date() : null,
            deletedAt: null,
          },
          update: {
            ...(inst.account ? { accountLogin: inst.account.login } : {}),
            ...(inst.repository_selection
              ? { repositorySelection: inst.repository_selection }
              : {}),
            ...(inst.permissions ? { permissions: inst.permissions as Prisma.InputJsonValue } : {}),
            ...(inst.events ? { events: inst.events as Prisma.InputJsonValue } : {}),
            suspendedAt:
              action === "suspend" ? new Date() : action === "unsuspend" ? null : undefined,
            deletedAt: null,
          },
        });
      }

      await prisma.gitHubWebhookDelivery.update({
        where: { deliveryId },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return { accepted: true, deliveryId, event, action, outcome: "PROCESSED" };
    }

    if (
      event === "installation_repositories" &&
      action === "removed" &&
      payload.installation &&
      payload.repositories_removed
    ) {
      const existingInst = await prisma.gitHubInstallation.findUnique({
        where: { installationId: payload.installation.id },
        select: { id: true },
      });
      if (existingInst && payload.repositories_removed.length > 0) {
        const removedNames = payload.repositories_removed.map((r) => r.full_name);
        await prisma.gitHubRepoLink.updateMany({
          where: { installationId: existingInst.id, fullName: { in: removedNames } },
          data: {
            autoReviewEnabled: false,
            autoPublishEnabled: false,
            syncStatus: "REMOVED_FROM_INSTALLATION",
          },
        });
      }
      await prisma.gitHubWebhookDelivery.update({
        where: { deliveryId },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return { accepted: true, deliveryId, event, action, outcome: "PROCESSED" };
    }

    if (event === "pull_request" && payload.pull_request && repositoryFullName) {
      const pr = payload.pull_request;
      const links = await prisma.gitHubRepoLink.findMany({
        where: {
          fullName: repositoryFullName,
          ...(payload.repository?.id ? { githubRepoId: String(payload.repository.id) } : {}),
        },
        include: { installation: true },
      });

      if (links.length === 0) {
        await prisma.gitHubWebhookDelivery.update({
          where: { deliveryId },
          data: { status: "IGNORED", processedAt: new Date() },
        });
        return { accepted: true, deliveryId, event, action, outcome: "IGNORED" };
      }

      // If webhook includes an installation ID, enforce matching installation when link specifies one
      const matchingLinks = links.filter((l) => {
        if (!installationId || !l.installation) return true;
        return l.installation.installationId === installationId && !l.installation.deletedAt;
      });

      if (matchingLinks.length === 0) {
        await prisma.gitHubWebhookDelivery.update({
          where: { deliveryId },
          data: { status: "IGNORED", processedAt: new Date() },
        });
        return { accepted: true, deliveryId, event, action, outcome: "IGNORED" };
      }

      let triggeredAnalysisId: string | undefined;

      for (const link of matchingLinks) {
        const nextState = pr.merged ? "MERGED" : pr.state === "open" ? "OPEN" : "CLOSED";
        await prisma.gitHubPullRequest.upsert({
          where: {
            repoLinkId_prNumber: {
              repoLinkId: link.id,
              prNumber: pr.number,
            },
          },
          create: {
            repoLinkId: link.id,
            repositoryId: link.repositoryId,
            prNumber: pr.number,
            githubPrId: String(pr.id),
            title: scrubSensitiveSecrets(pr.title).slice(0, 300),
            state: nextState,
            isDraft: pr.draft,
            authorLogin: pr.user?.login ?? "unknown",
            baseBranch: pr.base.ref,
            baseSha: pr.base.sha,
            headBranch: pr.head.ref,
            headSha: pr.head.sha,
            htmlUrl: pr.html_url,
          },
          update: {
            title: scrubSensitiveSecrets(pr.title).slice(0, 300),
            state: nextState,
            isDraft: pr.draft,
            baseBranch: pr.base.ref,
            baseSha: pr.base.sha,
            headBranch: pr.head.ref,
            headSha: pr.head.sha,
            htmlUrl: pr.html_url,
          },
        });

        const allowedEvents = Array.isArray(link.reviewOnEvents)
          ? link.reviewOnEvents.filter((e): e is string => typeof e === "string")
          : ["opened", "synchronize", "reopened"];

        if (
          link.autoReviewEnabled &&
          pr.state === "open" &&
          !pr.draft &&
          action &&
          allowedEvents.includes(action)
        ) {
          const queued = await queuePullRequestAnalysis({
            ownerId: link.ownerId,
            repositoryId: link.repositoryId,
            prNumber: pr.number,
            triggerSource: "WEBHOOK",
            webhookDeliveryId: deliveryId,
            fetchImpl: params.fetchImpl,
            skipEnqueue: params.skipEnqueue,
          });
          triggeredAnalysisId = queued.analysis.id;
        }
      }

      await prisma.gitHubWebhookDelivery.update({
        where: { deliveryId },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return {
        accepted: true,
        deliveryId,
        event,
        action,
        outcome: "PROCESSED",
        analysisId: triggeredAnalysisId,
      };
    }

    await prisma.gitHubWebhookDelivery.update({
      where: { deliveryId },
      data: { status: "IGNORED", processedAt: new Date() },
    });
    return { accepted: true, deliveryId, event, action, outcome: "IGNORED" };
  } catch (error) {
    const safeErr = scrubSensitiveSecrets(
      error instanceof Error ? error.message : String(error),
    ).slice(0, 500);
    await prisma.gitHubWebhookDelivery.update({
      where: { deliveryId },
      data: {
        status: "FAILED",
        errorMessage: safeErr,
        processedAt: new Date(),
      },
    });
    throw error;
  }
}
