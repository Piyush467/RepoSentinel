import { z } from "zod";

export const serviceConnectivityStatusSchema = z.enum(["connected", "disconnected", "degraded"]);

export const apiHealthStatusSchema = z.enum(["ok", "degraded"]);

export const healthCheckDataSchema = z.object({
  status: apiHealthStatusSchema,
  application: z.string(),
  version: z.string(),
  environment: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  services: z.object({
    database: serviceConnectivityStatusSchema,
  }),
});

export const healthCheckResponseSchema = z.object({
  status: z.literal("success"),
  data: healthCheckDataSchema,
  timestamp: z.string(),
});
