import type { AssistantEvidenceItem, ValidatedCitationDraft } from "../types.js";
import type { GeneratedAnswerDraft } from "./answer-generator.js";

export interface CitationValidationResult {
  passed: boolean;
  validatedCitations: ValidatedCitationDraft[];
  invalidCitationIds: string[];
  ungroundedFileReferences: string[];
  cleanedAnswer: string;
  feedbackMessage: string | null;
}

function extractInlineEvidenceIds(answerText: string): string[] {
  const matches = [...answerText.matchAll(/\[(E\d+)\]/g)];
  return [...new Set(matches.map((m) => m[1] ?? ""))].filter(Boolean);
}

function findUngroundedFileLineClaims(
  answerText: string,
  evidence: AssistantEvidenceItem[],
): string[] {
  const pattern = /\b([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]+):(\d+)(?:-(\d+))?\b/g;
  const ungrounded: string[] = [];

  for (const match of answerText.matchAll(pattern)) {
    const claimedPath = match[1] ?? "";
    const claimedStart = Number(match[2] ?? 0);
    const claimedEnd = Number(match[3] ?? claimedStart);

    const isBackedByEvidence = evidence.some((item) => {
      const pathMatches =
        item.relativePath === claimedPath || item.relativePath.endsWith(`/${claimedPath}`);
      if (!pathMatches) return false;
      return claimedStart >= item.startLine - 2 && claimedEnd <= item.endLine + 2;
    });

    if (!isBackedByEvidence) {
      ungrounded.push(`${claimedPath}:${claimedStart}${match[3] ? `-${claimedEnd}` : ""}`);
    }
  }

  return [...new Set(ungrounded)];
}

export function validateDraftCitations(params: {
  draft: GeneratedAnswerDraft;
  evidence: AssistantEvidenceItem[];
}): CitationValidationResult {
  const { draft, evidence } = params;
  const evidenceById = new Map(evidence.map((e) => [e.evidenceId, e]));

  const inlineIds = extractInlineEvidenceIds(draft.answer);
  const allClaimedIds = [...new Set([...draft.citedEvidenceIds, ...inlineIds])];

  const invalidCitationIds: string[] = [];
  const validatedMap = new Map<string, ValidatedCitationDraft>();

  for (const id of allClaimedIds) {
    const item = evidenceById.get(id);
    if (!item) {
      invalidCitationIds.push(id);
      continue;
    }
    validatedMap.set(id, {
      evidenceId: item.evidenceId,
      chunkId: item.chunkId,
      fileId: item.fileId,
      relativePath: item.relativePath,
      startLine: item.startLine,
      endLine: item.endLine,
      symbolName: item.symbolName,
      qualifiedName: item.qualifiedName,
      language: item.language,
      retrievalMethod: item.retrievalMethod,
      score: item.score,
    });
  }

  const ungroundedFileReferences = findUngroundedFileLineClaims(draft.answer, evidence);

  let cleanedAnswer = draft.answer;
  for (const invalidId of invalidCitationIds) {
    cleanedAnswer = cleanedAnswer.replaceAll(`[${invalidId}]`, "");
  }
  cleanedAnswer = cleanedAnswer.replace(/[ \t]{2,}/g, " ").trim();

  const missingCitationsForNonAbstained =
    !draft.abstained && evidence.length > 0 && validatedMap.size === 0;

  const passed =
    invalidCitationIds.length === 0 &&
    ungroundedFileReferences.length === 0 &&
    !missingCitationsForNonAbstained;

  const feedbackParts: string[] = [];
  if (invalidCitationIds.length > 0) {
    feedbackParts.push(
      `Invalid evidence IDs not present in retrieved context: ${invalidCitationIds.join(", ")}.`,
    );
  }
  if (ungroundedFileReferences.length > 0) {
    feedbackParts.push(
      `Ungrounded file/line references not present in retrieved evidence: ${ungroundedFileReferences.join(", ")}.`,
    );
  }
  if (missingCitationsForNonAbstained) {
    feedbackParts.push(
      "Non-abstained answer must cite at least one valid retrieved evidence ID (e.g. [E1]).",
    );
  }

  return {
    passed,
    validatedCitations: [...validatedMap.values()],
    invalidCitationIds,
    ungroundedFileReferences,
    cleanedAnswer,
    feedbackMessage: feedbackParts.length > 0 ? feedbackParts.join(" ") : null,
  };
}
