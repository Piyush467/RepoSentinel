import type { AiProviderName } from "@reposentinel/shared";
import type { AiChatMessage, AiGenerationRequest } from "../interfaces/ai-provider.interface.js";
import { AiProviderError } from "./ai-error.js";

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  jitterRatio?: number;
  randomFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeBackoffDelayMs(params: {
  attempt: number;
  baseDelayMs: number;
  jitterRatio?: number;
  randomFn?: () => number;
}): number {
  const jitterRatio = params.jitterRatio ?? 0.25;
  const randomFn = params.randomFn ?? Math.random;
  const exponential = params.baseDelayMs * Math.pow(2, params.attempt);
  const jitterWindow = exponential * jitterRatio;
  const jitterOffset = (randomFn() * 2 - 1) * jitterWindow;
  return Math.max(0, Math.round(exponential + jitterOffset));
}

export async function executeWithBoundedRetry<T>(
  operation: (attemptNumber: number) => Promise<T>,
  options: RetryOptions,
): Promise<{ result: T; attempts: number }> {
  const maxRetries = Math.max(0, options.maxRetries);
  const sleepFn = options.sleepFn ?? defaultSleep;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await operation(attempt + 1);
      return { result, attempts: attempt + 1 };
    } catch (error) {
      lastError = error;
      const isRetryable = error instanceof AiProviderError ? error.retryable : false;
      if (!isRetryable || attempt >= maxRetries) {
        throw error;
      }

      const delayMs = computeBackoffDelayMs({
        attempt,
        baseDelayMs: options.baseDelayMs,
        jitterRatio: options.jitterRatio,
        randomFn: options.randomFn,
      });
      await sleepFn(delayMs);
    }
  }

  throw lastError;
}

export async function withAbortTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException(`Timed out after ${timeoutMs}ms`, "TimeoutError"));
  }, timeoutMs);

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => {
        reject(
          controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new DOMException(`Timed out after ${timeoutMs}ms`, "TimeoutError"),
        );
      },
      { once: true },
    );
  });

  try {
    return await Promise.race([run(controller.signal), timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}

export function validateAiRequest(
  request: AiGenerationRequest,
  provider: AiProviderName,
): {
  messages: AiChatMessage[];
  systemInstruction?: string;
} {
  if (
    request.temperature !== undefined &&
    (!Number.isFinite(request.temperature) || request.temperature < 0 || request.temperature > 2)
  ) {
    throw new AiProviderError({
      provider,
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: "Invalid temperature: expected a finite number between 0 and 2.",
    });
  }

  if (
    request.maxTokens !== undefined &&
    (!Number.isInteger(request.maxTokens) || request.maxTokens <= 0)
  ) {
    throw new AiProviderError({
      provider,
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: "Invalid maxTokens: expected a positive integer.",
    });
  }

  if (
    request.timeoutMs !== undefined &&
    (!Number.isInteger(request.timeoutMs) || request.timeoutMs < 100)
  ) {
    throw new AiProviderError({
      provider,
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: "Invalid timeoutMs: expected an integer of at least 100 ms.",
    });
  }

  const systemParts: string[] = [];
  if (request.systemPrompt?.trim()) {
    systemParts.push(request.systemPrompt.trim());
  }

  const normalizedMessages: AiChatMessage[] = [];
  if (request.messages && request.messages.length > 0) {
    for (const msg of request.messages) {
      const content = msg.content?.trim() ?? "";
      if (!content) continue;
      if (msg.role === "system") {
        systemParts.push(content);
      } else {
        normalizedMessages.push({ role: msg.role, content });
      }
    }
  } else if (request.prompt?.trim()) {
    normalizedMessages.push({ role: "user", content: request.prompt.trim() });
  }

  if (normalizedMessages.length === 0) {
    throw new AiProviderError({
      provider,
      category: "INVALID_REQUEST",
      statusCode: 400,
      retryable: false,
      fallbackEligible: false,
      message: "AI generation request requires a non-empty prompt or non-system message.",
    });
  }

  return {
    messages: normalizedMessages,
    systemInstruction: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
  };
}
