import type { FindingSeverity } from "@reposentinel/shared";

export const SEVERITY_FILL: Record<FindingSeverity, string> = {
  CRITICAL: "bg-sev-critical",
  HIGH: "bg-sev-high",
  MEDIUM: "bg-sev-medium",
  LOW: "bg-sev-low",
  INFO: "bg-border-strong",
};
