import { z } from "zod";

export {
  githubImportSchema,
  repositoryFilesQuerySchema,
  zipUploadMetadataSchema,
  type GithubImportInput,
  type RepositoryFilesQuery,
  type ZipUploadMetadataInput,
} from "@reposentinel/shared";

export const repositoryIdParamsSchema = z.object({
  id: z.string().trim().min(4).max(64),
});
