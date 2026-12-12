"use client";

import type {
  FindingCategory,
  FindingSeverity,
  FindingStatus,
  ScannerStageStatus,
  SecurityScanStatus,
} from "@reposentinel/shared";
import { Badge } from "@/components/ui/badge";

export function ScanStatusBadge({ status }: { status?: SecurityScanStatus | null }) {
  if (!status) {
    return <Badge variant="secondary">NOT SCANNED</Badge>;
  }

  switch (status) {
    case "COMPLETED":
      return <Badge variant="default">COMPLETED</Badge>;
    case "PARTIAL":
      return <Badge variant="warning">PARTIAL</Badge>;
    case "FAILED":
      return <Badge variant="destructive">FAILED</Badge>;
    default:
      return <Badge variant="cyan">{status.replace(/_/g, " ")}</Badge>;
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
    <Badge variant={variant} className="font-mono text-[10px]">
      {label}: {status.replace(/_/g, " ")}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  switch (severity) {
    case "CRITICAL":
      return (
        <Badge variant="destructive" className="bg-red-500/20 text-red-200 border-red-400/50">
          CRITICAL
        </Badge>
      );
    case "HIGH":
      return <Badge variant="destructive">HIGH</Badge>;
    case "MEDIUM":
      return <Badge variant="warning">MEDIUM</Badge>;
    case "LOW":
      return <Badge variant="cyan">LOW</Badge>;
    default:
      return <Badge variant="secondary">INFO</Badge>;
  }
}

export function CategoryBadge({ category }: { category: FindingCategory }) {
  switch (category) {
    case "SECURITY":
      return <Badge variant="cyan">SECURITY</Badge>;
    case "SECRET":
      return <Badge variant="destructive">SECRET</Badge>;
    case "DEPENDENCY_VULNERABILITY":
      return <Badge variant="warning">DEPENDENCY CVE</Badge>;
    case "CODE_QUALITY":
      return <Badge variant="secondary">CODE QUALITY</Badge>;
  }
}

export function FindingStatusBadge({ status }: { status: FindingStatus }) {
  switch (status) {
    case "OPEN":
      return <Badge variant="warning">OPEN</Badge>;
    case "CONFIRMED":
      return <Badge variant="destructive">CONFIRMED</Badge>;
    case "FIXED":
      return <Badge variant="default">FIXED</Badge>;
    case "IGNORED":
      return <Badge variant="secondary">IGNORED</Badge>;
  }
}
