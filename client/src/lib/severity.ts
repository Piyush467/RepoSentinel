import type { FindingSeverity } from "@reposentinel/shared";

export const SEVERITY_FILL: Record<FindingSeverity, string> = {
  CRITICAL: "bg-sev-critical",
  HIGH: "bg-sev-high",
  MEDIUM: "bg-sev-medium",
  LOW: "bg-sev-low",
  INFO: "bg-border-strong",
};

const LANGUAGE_FILLS = [
  "bg-primary",
  "bg-sev-low",
  "bg-foreground",
  "bg-sev-medium",
  "bg-sev-high",
  "bg-border-strong",
];

/** Chart fill for the nth largest language. */
export function languageFill(index: number): string {
  return LANGUAGE_FILLS[index % LANGUAGE_FILLS.length]!;
}
