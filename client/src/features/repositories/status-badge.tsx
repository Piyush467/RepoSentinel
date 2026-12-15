import type { IngestionStatus, RepositorySourceType } from "@reposentinel/shared";
import { CheckCircle2, Clock, FileArchive, GitBranch, Loader2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

export function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function IngestionStatusBadge({ status }: { status: IngestionStatus }) {
  switch (status) {
    case "COMPLETED":
      return (
        <Badge variant="default">
          <CheckCircle2 className="h-3 w-3" />
          Ready
        </Badge>
      );
    case "FAILED":
      return (
        <Badge variant="destructive">
          <XCircle className="h-3 w-3" />
          Failed
        </Badge>
      );
    case "PENDING":
      return (
        <Badge variant="secondary">
          <Clock className="h-3 w-3" />
          Queued
        </Badge>
      );
    case "DOWNLOADING":
    case "EXTRACTING":
    case "INDEXING_FILES":
      return (
        <Badge variant="cyan">
          <Loader2 className="h-3 w-3 animate-spin" />
          {status === "INDEXING_FILES"
            ? "Reading files"
            : status === "DOWNLOADING"
              ? "Downloading"
              : "Extracting"}
        </Badge>
      );
  }
}

export function SourceTypeBadge({ sourceType }: { sourceType: RepositorySourceType }) {
  if (sourceType === "GITHUB") {
    return (
      <Badge variant="secondary">
        <GitBranch className="h-3 w-3 text-primary" />
        GitHub
      </Badge>
    );
  }

  return (
    <Badge variant="secondary">
      <FileArchive className="h-3 w-3 text-success" />
      ZIP
    </Badge>
  );
}
