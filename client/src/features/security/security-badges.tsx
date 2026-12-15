"use client";

import type {
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  ScannerStageStatus,
  SecurityScanStatus,
} from "@reposentinel/shared";
import { Badge } from "@/components/ui/badge";

function sentence(value: string): string {
  const text = value.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function ScanStatusBadge({ status }: { status?: SecurityScanStatus | null }) {
  if (!status) {
    return <Badge variant="secondary">Not scanned</Badge>;
  }

  switch (status) {
    case "COMPLETED":
      return <Badge variant="default">Complete</Badge>;
    case "PARTIAL":
      return <Badge variant="warning">Partly complete</Badge>;
    case "FAILED":
      return <Badge variant="destructive">Failed</Badge>;
    default:
      return <Badge variant="cyan">{sentence(status)}</Badge>;
  }
}

export function ScannerStageBadge({
  label,
  status,
}: {
  label: string;
  status: ScannerStageStatus;
}) {
  const variant =
    status === "COMPLETED"
      ? "default"
      : status === "SKIPPED_UNAVAILABLE"
        ? "warning"
        : status === "FAILED"
          ? "destructive"
          : "secondary";

  return (
    <Badge variant={variant}>
      {label}: {status === "SKIPPED_UNAVAILABLE" ? "not installed" : sentence(status).toLowerCase()}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  switch (severity) {
    case "CRITICAL":
      return (
        <Badge variant="destructive" className="bg-danger text-destructive-foreground">
          Critical
        </Badge>
      );
    case "HIGH":
      return (
        <Badge variant="destructive" className="bg-high/10 text-high">
          High
        </Badge>
      );
    case "MEDIUM":
      return <Badge variant="warning">Medium</Badge>;
    case "LOW":
      return <Badge variant="cyan">Low</Badge>;
    default:
      return <Badge variant="secondary">Info</Badge>;
  }
}

export function CategoryBadge({ category }: { category: FindingCategory }) {
  switch (category) {
    case "SECURITY":
      return <Badge variant="cyan">Security</Badge>;
    case "SECRET":
      return <Badge variant="destructive">Secret</Badge>;
    case "DEPENDENCY_VULNERABILITY":
      return <Badge variant="warning">Vulnerable package</Badge>;
    case "CODE_QUALITY":
      return <Badge variant="secondary">Code quality</Badge>;
  }
}

export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  switch (status) {
    case "OPEN":
      return <Badge variant="warning">Open</Badge>;
    case "CONFIRMED":
      return <Badge variant="destructive">Confirmed</Badge>;
    case "FIXED":
      return <Badge variant="default">Fixed</Badge>;
    case "IGNORED":
      return <Badge variant="secondary">Ignored</Badge>;
  }
}
