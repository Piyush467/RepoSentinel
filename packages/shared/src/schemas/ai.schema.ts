import { z } from "zod";

export const aiProviderNameSchema = z.enum(["gemini", "ollama"]);

export const aiProviderHealthStateSchema = z.enum([
  "healthy",
  "unconfigured",
  "disabled",
  "unavailable",
  "degraded",
]);

export const aiProviderRoleSchema = z.enum(["primary", "fallback", "secondary"]);

export const aiProviderHealthStatusSchema = z.object({
  provider: aiProviderNameSchema,
  role: aiProviderRoleSchema,
  configured: z.boolean(),
  enabled: z.boolean(),
  reachable: z.boolean(),
  modelAvailable: z.boolean(),
  modelName: z.string(),
  status: aiProviderHealthStateSchema,
  latencyMs: z.number().int().nonnegative().nullable(),
  message: z.string(),
  checkedAt: z.string(),
});

export const aiOverallStatusSchema = z.enum(["ready", "degraded", "unavailable"]);

export const aiHealthSummaryPayloadSchema = z.object({
  primaryProvider: aiProviderNameSchema,
  fallbackProvider: aiProviderNameSchema,
  fallbackEnabled: z.boolean(),
  overallStatus: aiOverallStatusSchema,
  providers: z.array(aiProviderHealthStatusSchema),
  checkedAt: z.string(),
});

export const aiHealthResponseSchema = z.object({
  status: z.literal("success"),
  data: aiHealthSummaryPayloadSchema,
  timestamp: z.string(),
});
