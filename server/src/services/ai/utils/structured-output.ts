import type { AiProviderName } from "@reposentinel/shared";
import { z } from "zod";
import { AiProviderError } from "./ai-error.js";

function stripDisallowedJsonSchemaKeywords(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(stripDisallowedJsonSchemaKeywords);
  }
  if (!node || typeof node !== "object") {
    return node;
  }

  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema") continue;
    cleaned[key] = stripDisallowedJsonSchemaKeywords(value);
  }
  return cleaned;
}

export function zodSchemaToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const raw = z.toJSONSchema(schema);
  return stripDisallowedJsonSchemaKeywords(raw) as Record<string, unknown>;
}

function unwrapOptionalJsonCodeFence(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fencedMatch?.[1]?.trim() ?? trimmed;
}

export function parseAndValidateStructuredOutput<TSchema extends z.ZodTypeAny>(params: {
  rawText: string;
  schema: TSchema;
  provider: AiProviderName;
  model: string;
}): z.infer<TSchema> {
  const candidate = unwrapOptionalJsonCodeFence(params.rawText);
  if (!candidate) {
    throw new AiProviderError({
      provider: params.provider,
      category: "MALFORMED_OUTPUT",
      statusCode: 502,
      retryable: false,
      fallbackEligible: false,
      message: `${params.provider} model '${params.model}' returned an empty structured response.`,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(candidate);
  } catch (error) {
    throw new AiProviderError({
      provider: params.provider,
      category: "MALFORMED_OUTPUT",
      statusCode: 502,
      retryable: false,
      fallbackEligible: false,
      message: `${params.provider} model '${params.model}' returned invalid JSON output.`,
      cause: error,
    });
  }

  const validation = params.schema.safeParse(parsedJson);
  if (!validation.success) {
    const issueSummary = validation.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
      .join("; ");

    throw new AiProviderError({
      provider: params.provider,
      category: "MALFORMED_OUTPUT",
      statusCode: 502,
      retryable: false,
      fallbackEligible: false,
      message: `${params.provider} structured output failed schema validation (${issueSummary}).`,
    });
  }

  return validation.data;
}
