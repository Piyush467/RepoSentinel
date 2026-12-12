import { findingsQuerySchema, updateFindingStatusBodySchema } from "@reposentinel/shared";
import { z } from "zod";

export const repoParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
});

export const repoScanParamsSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
  scanId: z.string().cuid("Invalid scan identifier"),
});

export const repoFindingParamsSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
  findingId: z.string().cuid("Invalid finding identifier"),
});

export { findingsQuerySchema, updateFindingStatusBodySchema };
