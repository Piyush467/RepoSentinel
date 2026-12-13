import {
  analyticsActivityQuerySchema,
  analyticsFilterQuerySchema,
  securityAnalyticsFindingsQuerySchema,
} from "@reposentinel/shared";
import { z } from "zod";

export const repoParamSchema = z.object({
  id: z.string().cuid("Invalid repository identifier"),
});

export {
  analyticsActivityQuerySchema,
  analyticsFilterQuerySchema,
  securityAnalyticsFindingsQuerySchema,
};
