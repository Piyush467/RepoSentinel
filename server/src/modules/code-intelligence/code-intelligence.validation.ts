import { z } from "zod";

export {
  codeDependenciesQuerySchema,
  codeSymbolsQuerySchema,
  dependencyGraphQuerySchema,
  type CodeDependenciesQuery,
  type CodeSymbolsQuery,
  type DependencyGraphQuery,
} from "@reposentinel/shared";

export const repoParamSchema = z.object({
  id: z.string().trim().min(4).max(64),
});

export const repoSymbolParamsSchema = z.object({
  id: z.string().trim().min(4).max(64),
  symbolId: z.string().trim().min(4).max(64),
});

export const repoFileParamsSchema = z.object({
  id: z.string().trim().min(4).max(64),
  fileId: z.string().trim().min(4).max(64),
});
