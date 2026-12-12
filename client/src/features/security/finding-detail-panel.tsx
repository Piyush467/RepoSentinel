"use client";

import type { FindingStatus, ScanFindingItem } from "@reposentinel/shared";
import { ExternalLink, FileCode2, ShieldAlert, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CategoryBadge, FindingStatusBadge, SeverityBadge } from "./security-badges";

const STATUS_ACTIONS: Array<{ value: FindingStatus; label: string }> = [
  { value: "OPEN", label: "Open" },
  { value: "CONFIRMED", label: "Confirm" },
  { value: "FIXED", label: "Mark Fixed" },
  { value: "IGNORED", label: "Ignore" },
];

export function FindingDetailPanel({
  finding,
  isUpdating,
  onChangeStatus,
}: {
  finding: ScanFindingItem | null;
  isUpdating: boolean;
  onChangeStatus: (findingId: string, status: FindingStatus) => void;
}) {
  if (!finding) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <ShieldAlert className="h-8 w-8 text-muted-foreground/60" />
          <p className="mt-3 text-sm font-medium text-foreground">No finding selected</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Select any finding row to inspect evidence, location, remediation guidance, and update
            its triage status.
          </p>
        </CardContent>
      </Card>
    );
  }

  const fixedVersion =
    typeof finding.metadata?.fixedVersion === "string" ? finding.metadata.fixedVersion : null;
  const installedVersion =
    typeof finding.metadata?.installedVersion === "string"
      ? finding.metadata.installedVersion
      : null;
  const references = Array.isArray(finding.metadata?.references)
    ? finding.metadata.references.filter((r): r is string => typeof r === "string")
    : [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <CategoryBadge category={finding.category} />
          <FindingStatusBadge status={finding.status} />
          <span className="ml-auto font-mono text-[11px] text-muted-foreground">
            {finding.tool} · {finding.confidence} confidence
          </span>
        </div>
        <CardTitle className="mt-2 text-base">{finding.title}</CardTitle>
        <CardDescription className="font-mono text-xs text-slate-400">
          Rule: {finding.ruleId}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4 text-xs">
        <div className="rounded-md border border-border bg-[#070b12] p-3">
          <div className="flex items-center gap-2 font-mono text-[11px] text-cyan-300">
            <FileCode2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {finding.relativePath}:{finding.startLine}
              {finding.endLine && finding.endLine !== finding.startLine
                ? `-${finding.endLine}`
                : ""}
            </span>
          </div>
          {finding.maskedEvidence && (
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded border border-border/70 bg-black/40 p-2 font-mono text-[11px] text-slate-200">
              {finding.maskedEvidence}
            </pre>
          )}
        </div>

        <div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Description
          </div>
          <p className="mt-1 leading-relaxed text-slate-300">{finding.description}</p>
        </div>

        {(installedVersion || fixedVersion) && (
          <div className="grid gap-2 rounded-md border border-border bg-[#070b12] p-2.5 sm:grid-cols-2">
            {installedVersion && (
              <div>
                <div className="font-mono text-[10px] uppercase text-muted-foreground">
                  Installed Version
                </div>
                <div className="mt-0.5 font-mono text-slate-200">{installedVersion}</div>
              </div>
            )}
            {fixedVersion && (
              <div>
                <div className="font-mono text-[10px] uppercase text-muted-foreground">
                  Fixed Version
                </div>
                <div className="mt-0.5 font-mono text-emerald-300">{fixedVersion}</div>
              </div>
            )}
          </div>
        )}

        {finding.remediation && (
          <div className="rounded-md border border-emerald-500/20 bg-emerald-500/5 p-3">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-emerald-300">
              <Wrench className="h-3.5 w-3.5" />
              Remediation Guidance
            </div>
            <p className="mt-1 leading-relaxed text-slate-200">{finding.remediation}</p>
          </div>
        )}

        {references.length > 0 && (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Advisory References
            </div>
            <ul className="mt-1 space-y-1">
              {references.map((url) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan-400 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span className="truncate max-w-xs">{url}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="border-t border-border pt-3">
          <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Update Triage Status
          </div>
          <div className="flex flex-wrap gap-2">
            {STATUS_ACTIONS.map((opt) => (
              <Button
                key={opt.value}
                type="button"
                size="sm"
                variant={finding.status === opt.value ? "default" : "outline"}
                disabled={isUpdating || finding.status === opt.value}
                onClick={() => onChangeStatus(finding.id, opt.value)}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
