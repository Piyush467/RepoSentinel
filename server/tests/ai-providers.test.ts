import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { parseEnvironment } from "../src/config/env.js";
import {
  AiGenerationService,
  AiProviderError,
  GeminiProvider,
  OllamaProvider,
  computeBackoffDelayMs,
  sanitizeSensitiveErrorText,
  type GeminiSdkClient,
} from "../src/services/ai/index.js";
import { logger } from "../src/utils/logger.js";

const AnalysisSummarySchema = z.object({
  summary: z.string().min(1),
  riskLevel: z.enum(["low", "medium", "high"]),
  lineCount: z.number().int().nonnegative(),
});

function createFakeGeminiClient(
  overrides: Partial<GeminiSdkClient["models"]> = {},
): GeminiSdkClient {
  return {
    models: {
      generateContent:
        overrides.generateContent ??
        (async () =>
          ({
            text: "Gemini response OK",
            modelVersion: "gemini-2.5-flash",
            candidates: [{ finishReason: "STOP" }],
            usageMetadata: {
              promptTokenCount: 12,
              candidatesTokenCount: 8,
              totalTokenCount: 20,
            },
          }) as never),
      get: overrides.get ?? (async () => ({ name: "models/gemini-2.5-flash" })),
    },
  };
}

function createFakeOllamaFetch(params: {
  tagsStatus?: number;
  tagsBody?: unknown;
  chatStatus?: number;
  chatBody?: unknown;
  chatError?: Error;
  chatDelayMs?: number;
}): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (url.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify(params.tagsBody ?? { models: [{ name: "qwen2.5-coder:7b" }] }),
        {
          status: params.tagsStatus ?? 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    if (url.endsWith("/api/chat")) {
      if (params.chatDelayMs) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, params.chatDelayMs);
          init?.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(init.signal?.reason ?? new DOMException("Aborted", "TimeoutError"));
            },
            { once: true },
          );
        });
      }
      if (params.chatError) {
        throw params.chatError;
      }
      return new Response(
        JSON.stringify(
          params.chatBody ?? {
            model: "qwen2.5-coder:7b",
            done: true,
            done_reason: "stop",
            message: { role: "assistant", content: "Ollama response OK" },
            prompt_eval_count: 15,
            eval_count: 9,
          },
        ),
        {
          status: params.chatStatus ?? 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    throw new Error(`Unexpected Ollama URL: ${url}`);
  }) as typeof fetch;
}

describe("AI Provider Abstraction (Part 7)", () => {
  it("supports Gemini generate() and normalizes token usage and telemetry", async () => {
    const provider = new GeminiProvider({
      apiKey: "AIzaSyFakeTestKey1234567890abcdef",
      modelName: "gemini-2.5-flash",
      clientFactory: () => createFakeGeminiClient(),
    });

    const res = await provider.generate({
      prompt: "Explain what this module does.",
      systemPrompt: "Be concise.",
      requestId: "req-gemini-1",
    });

    expect(res.text).toBe("Gemini response OK");
    expect(res.usage).toEqual({
      inputTokens: 12,
      outputTokens: 8,
      totalTokens: 20,
    });
    expect(res.telemetry.provider).toBe("gemini");
    expect(res.telemetry.model).toBe("gemini-2.5-flash");
    expect(res.telemetry.fallbackUsed).toBe(false);
    expect(res.telemetry.requestId).toBe("req-gemini-1");
  });

  it("classifies Gemini authentication errors as non-retryable and non-fallback-eligible without leaking keys", async () => {
    const secretKey = "AIzaSySuperSecretLeakCheck123456789";
    const gemini = new GeminiProvider({
      apiKey: secretKey,
      modelName: "gemini-2.5-flash",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            const err = new Error(
              `API key not valid for https://generativelanguage.googleapis.com?key=${secretKey}`,
            ) as Error & { status?: number };
            err.status = 403;
            throw err;
          },
        }),
    });

    const ollamaChatSpy = vi.fn();
    const ollama = new OllamaProvider({
      enabled: true,
      fetchImpl: (async () => {
        ollamaChatSpy();
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    });

    const service = new AiGenerationService({
      providers: { gemini, ollama },
      maxRetries: 2,
      sleepFn: async () => undefined,
    });

    let caught: unknown;
    try {
      await service.generate({ prompt: "Hello" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AiProviderError);
    const aiErr = caught as AiProviderError;
    expect(aiErr.category).toBe("AUTH_ERROR");
    expect(aiErr.retryable).toBe(false);
    expect(aiErr.fallbackEligible).toBe(false);
    expect(aiErr.safeMessage).not.toContain(secretKey);
    expect(ollamaChatSpy).not.toHaveBeenCalled();
  });

  it("handles Gemini transient 503 retries with bounded backoff and rate-limit / quota classification", async () => {
    let attempts = 0;
    const gemini = new GeminiProvider({
      apiKey: "AIzaSyTransientCheck1234567890",
      modelName: "gemini-2.5-flash",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            attempts += 1;
            if (attempts < 3) {
              const err = new Error("Service Unavailable") as Error & { status?: number };
              err.status = 503;
              throw err;
            }
            return {
              text: "Recovered after retry",
              modelVersion: "gemini-2.5-flash",
              usageMetadata: {},
            } as never;
          },
        }),
    });

    const delays: number[] = [];
    const service = new AiGenerationService({
      providers: {
        gemini,
        ollama: new OllamaProvider({ enabled: false }),
      },
      maxRetries: 2,
      baseDelayMs: 100,
      randomFn: () => 0.5,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
    });

    const res = await service.generate({ prompt: "Retry test" });
    expect(res.text).toBe("Recovered after retry");
    expect(res.telemetry.attempts).toBe(3);
    expect(delays).toEqual([100, 200]);

    expect(
      computeBackoffDelayMs({ attempt: 1, baseDelayMs: 200, jitterRatio: 0.25, randomFn: () => 1 }),
    ).toBe(500);

    // Rate-limit (retryable + fallbackEligible) vs Quota Exhausted (non-retryable + fallbackEligible)
    const rateLimitGemini = new GeminiProvider({
      apiKey: "AIzaSyRateLimitCheck1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            const err = new Error("Too many requests per minute") as Error & { status?: number };
            err.status = 429;
            throw err;
          },
        }),
    });
    await expect(rateLimitGemini.generate({ prompt: "hi" })).rejects.toMatchObject({
      category: "RATE_LIMITED",
      retryable: true,
      fallbackEligible: true,
    });

    const quotaGemini = new GeminiProvider({
      apiKey: "AIzaSyQuotaCheck1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            const err = new Error(
              "You exceeded your current quota, please check billing",
            ) as Error & {
              status?: number;
            };
            err.status = 429;
            throw err;
          },
        }),
    });
    await expect(quotaGemini.generate({ prompt: "hi" })).rejects.toMatchObject({
      category: "QUOTA_EXHAUSTED",
      retryable: false,
      fallbackEligible: true,
    });
  });

  it("supports Ollama generate(), healthCheck(), missing models, and unreachable server errors", async () => {
    const healthyOllama = new OllamaProvider({
      enabled: true,
      modelName: "qwen2.5-coder:7b",
      fetchImpl: createFakeOllamaFetch({
        tagsBody: { models: [{ name: "qwen2.5-coder:7b" }] },
      }),
    });

    const health = await healthyOllama.healthCheck();
    expect(health.status).toBe("healthy");
    expect(health.modelAvailable).toBe(true);

    const genRes = await healthyOllama.generate({ prompt: "Summarize auth" });
    expect(genRes.text).toBe("Ollama response OK");
    expect(genRes.usage).toEqual({ inputTokens: 15, outputTokens: 9, totalTokens: 24 });

    const missingModelOllama = new OllamaProvider({
      enabled: true,
      modelName: "qwen2.5-coder:7b",
      fetchImpl: createFakeOllamaFetch({
        tagsBody: { models: [{ name: "llama3.2:3b" }] },
        chatStatus: 404,
        chatBody: { error: "model 'qwen2.5-coder:7b' not found, try pulling it first" },
      }),
    });
    const missingHealth = await missingModelOllama.healthCheck();
    expect(missingHealth.reachable).toBe(true);
    expect(missingHealth.modelAvailable).toBe(false);
    expect(missingHealth.status).toBe("unavailable");
    await expect(missingModelOllama.generate({ prompt: "hi" })).rejects.toMatchObject({
      category: "MODEL_MISSING",
      retryable: false,
    });

    const unreachableOllama = new OllamaProvider({
      enabled: true,
      fetchImpl: (async () => {
        throw new Error("connect ECONNREFUSED 127.0.0.1:11434");
      }) as typeof fetch,
    });
    const downHealth = await unreachableOllama.healthCheck();
    expect(downHealth.reachable).toBe(false);
    expect(downHealth.status).toBe("unavailable");
    await expect(unreachableOllama.generate({ prompt: "hi" })).rejects.toMatchObject({
      category: "UNAVAILABLE",
      retryable: true,
    });
  });

  it("falls back from Gemini to Ollama on eligible failure, and respects fallbackEnabled=false", async () => {
    const quotaGemini = new GeminiProvider({
      apiKey: "AIzaSyFallbackCheck1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            const err = new Error("Daily quota exceeded") as Error & { status?: number };
            err.status = 429;
            throw err;
          },
        }),
    });

    const ollama = new OllamaProvider({
      enabled: true,
      fetchImpl: createFakeOllamaFetch({}),
    });

    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const infoSpy = vi.spyOn(logger, "info").mockImplementation(() => undefined);

    try {
      const withFallback = new AiGenerationService({
        providers: { gemini: quotaGemini, ollama },
        fallbackEnabled: true,
        maxRetries: 0,
      });

      const res = await withFallback.generate({
        prompt: "SENSITIVE_PROMPT_SHOULD_NOT_BE_LOGGED",
      });
      expect(res.text).toBe("Ollama response OK");
      expect(res.telemetry.provider).toBe("ollama");
      expect(res.telemetry.fallbackUsed).toBe(true);
      expect(res.telemetry.fallbackFrom).toBe("gemini");

      // Verify neither secrets nor raw prompt were logged
      const allLogs = [...warnSpy.mock.calls, ...infoSpy.mock.calls]
        .map((c) => JSON.stringify(c))
        .join("\n");
      expect(allLogs).not.toContain("AIzaSyFallbackCheck");
      expect(allLogs).not.toContain("SENSITIVE_PROMPT_SHOULD_NOT_BE_LOGGED");

      const withoutFallback = new AiGenerationService({
        providers: { gemini: quotaGemini, ollama },
        fallbackEnabled: false,
        maxRetries: 0,
      });

      await expect(withoutFallback.generate({ prompt: "hi" })).rejects.toMatchObject({
        provider: "gemini",
        category: "QUOTA_EXHAUSTED",
      });
    } finally {
      warnSpy.mockRestore();
      infoSpy.mockRestore();
    }
  });

  it("does not retry or fall back on invalid requests", async () => {
    const geminiGenerateSpy = vi.fn();
    const ollamaGenerateSpy = vi.fn();

    const gemini = new GeminiProvider({
      apiKey: "AIzaSyInvalidReqCheck1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () => {
            geminiGenerateSpy();
            return { text: "never" } as never;
          },
        }),
    });
    const ollama = new OllamaProvider({
      enabled: true,
      fetchImpl: (async () => {
        ollamaGenerateSpy();
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    });

    const service = new AiGenerationService({
      providers: { gemini, ollama },
      maxRetries: 3,
      fallbackEnabled: true,
    });

    await expect(service.generate({ prompt: "   " })).rejects.toMatchObject({
      category: "INVALID_REQUEST",
      retryable: false,
      fallbackEligible: false,
    });
    expect(geminiGenerateSpy).not.toHaveBeenCalled();
    expect(ollamaGenerateSpy).not.toHaveBeenCalled();
  });

  it("validates structured JSON outputs with Zod and rejects malformed output cleanly", async () => {
    const validGemini = new GeminiProvider({
      apiKey: "AIzaSyStructuredOk1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () =>
            ({
              text: JSON.stringify({ summary: "Safe module", riskLevel: "low", lineCount: 42 }),
              modelVersion: "gemini-2.5-flash",
              usageMetadata: { promptTokenCount: 20 },
            }) as never,
        }),
    });

    const structuredRes = await validGemini.generateStructured({
      prompt: "Analyze module",
      schema: AnalysisSummarySchema,
    });
    expect(structuredRes.data).toEqual({
      summary: "Safe module",
      riskLevel: "low",
      lineCount: 42,
    });
    // Missing outputTokenCount remains null rather than fabricated
    expect(structuredRes.usage).toEqual({
      inputTokens: 20,
      outputTokens: null,
      totalTokens: null,
    });

    const malformedJsonOllama = new OllamaProvider({
      enabled: true,
      fetchImpl: createFakeOllamaFetch({
        chatBody: {
          model: "qwen2.5-coder:7b",
          done: true,
          message: { role: "assistant", content: "{not-valid-json" },
        },
      }),
    });
    await expect(
      malformedJsonOllama.generateStructured({
        prompt: "Analyze",
        schema: AnalysisSummarySchema,
      }),
    ).rejects.toMatchObject({ category: "MALFORMED_OUTPUT" });

    const schemaMismatchGemini = new GeminiProvider({
      apiKey: "AIzaSySchemaMismatch1234567890",
      clientFactory: () =>
        createFakeGeminiClient({
          generateContent: async () =>
            ({
              text: JSON.stringify({ summary: "Oops", riskLevel: "critical", lineCount: -5 }),
            }) as never,
        }),
    });
    await expect(
      schemaMismatchGemini.generateStructured({
        prompt: "Analyze",
        schema: AnalysisSummarySchema,
      }),
    ).rejects.toMatchObject({ category: "MALFORMED_OUTPUT" });
  });

  it("enforces request timeouts and scrubs credentials from error messages", async () => {
    const slowOllama = new OllamaProvider({
      enabled: true,
      timeoutMs: 120,
      fetchImpl: createFakeOllamaFetch({ chatDelayMs: 2000 }),
    });

    await expect(
      slowOllama.generate({ prompt: "Slow request", timeoutMs: 120 }),
    ).rejects.toMatchObject({
      category: "TIMEOUT",
      retryable: true,
      fallbackEligible: true,
    });

    const scrubbed = sanitizeSensitiveErrorText(
      "Request failed for ?key=AIzaSySecret1234567890abcdef and Bearer tok_12345",
      ["customSecret999"],
    );
    expect(scrubbed).not.toContain("AIzaSySecret");
    expect(scrubbed).not.toContain("tok_12345");
  });

  it("validates AI environment configuration and preserves optional Ollama defaults", () => {
    const parsed = parseEnvironment({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
      JWT_SECRET: "a-very-long-test-jwt-secret-that-is-over-32-chars",
    });

    expect(parsed.AI_PRIMARY_PROVIDER).toBe("gemini");
    expect(parsed.AI_FALLBACK_PROVIDER).toBe("ollama");
    expect(parsed.GEMINI_API_KEY).toBe("");
    expect(parsed.GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(parsed.GEMINI_TIMEOUT_MS).toBe(30_000);
    expect(parsed.OLLAMA_ENABLED).toBe(false);
    expect(parsed.OLLAMA_TIMEOUT_MS).toBe(45_000);
    expect(parsed.AI_FALLBACK_ENABLED).toBe(true);
    expect(parsed.AI_MAX_RETRIES).toBe(2);

    expect(() =>
      parseEnvironment({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
        JWT_SECRET: "a-very-long-test-jwt-secret-that-is-over-32-chars",
        GEMINI_TIMEOUT_MS: "50",
      }),
    ).toThrow(/Invalid environment configuration/);
  });
});
