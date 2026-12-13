"use client";

import * as React from "react";
import type { PatchValidationStatus, ProposedPatchItem } from "@reposentinel/shared";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  FileCode2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useProposedPatchDetailQuery, useValidatePatchMutation } from "@/hooks/use-code-review";
import { ApiClientError } from "@/lib/api-client";

function PatchStatusBadge({ status }: { status: PatchValidationStatus }) {
  switch (status) {
    case "VALID":
      return (
        <Badge variant="default" className="gap-1">
          <CheckCircle2 className="h-3 w-3" />
          VALID (SYNTAX & HASH)
        </Badge>
      );
    case "SYNTAX_INVALID":
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="h-3 w-3" />
          SYNTAX INVALID
        </Badge>
      );
    case "STALE":
      return (
        <Badge variant="warning" className="gap-1">
          <AlertTriangle className="h-3 w-3" />
          STALE (FILE CHANGED)
        </Badge>
      );
    case "REJECTED":
      return (
        <Badge variant="destructive" className="gap-1">
          <ShieldAlert className="h-3 w-3" />
          REJECTED
        </Badge>
      );
  }
}

export function PatchViewerPanel({
  repositoryId,
  patches,
  selectedPatchId,
  onSelectPatch,
}: {
  repositoryId: string;
  patches: ProposedPatchItem[];
  selectedPatchId: string | null;
  onSelectPatch: (patchId: string) => void;
}) {
  const [viewMode, setViewMode] = React.useState<"split" | "unified">("split");
  const activeId = selectedPatchId ?? patches[0]?.id ?? null;

  const livePatchQuery = useProposedPatchDetailQuery(repositoryId, activeId, Boolean(activeId));
  const validateMutation = useValidatePatchMutation(repositoryId);

  const patch = livePatchQuery.data ?? patches.find((item) => item.id === activeId) ?? null;

  if (patches.length === 0 || !patch) {
    return (
      <Card className="border-dashed border-border bg-card/40">
        <CardContent className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-secondary/70 text-cyan-400">
            <Code2 className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-foreground">No proposed patches yet</h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
            Generate a proposal-only patch from any Finding or Refactoring Recommendation to inspect
            the before/after code, unified diff, and non-executing syntax validation.
          </p>
        </CardContent>
      </Card>
    );
  }

  const isStaleOrRejected =
    patch.validationStatus === "STALE" || patch.validationStatus === "REJECTED";
  const originalLines = patch.originalSnippet.split(/\r\n|\r|\n/);
  const proposedLines = patch.proposedReplacement.split(/\r\n|\r|\n/);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-amber-200">
            <ShieldCheck className="h-4 w-4 text-amber-400" />
            NOT APPLIED — Proposal Only
          </div>
          <Badge
            variant="warning"
            className="border-amber-500/40 font-mono text-[10px] text-amber-200"
          >
            applied: false
          </Badge>
        </div>
        <p className="mt-1 leading-relaxed text-amber-200/90">
          Proposed patches are read-only engineering suggestions. RepoSentinel never modifies
          imported repository files on disk, never applies patches automatically, and never executes
          code.
        </p>
      </div>

      {patches.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            Patches ({patches.length}):
          </span>
          {patches.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={item.id === patch.id ? "default" : "outline"}
              onClick={() => onSelectPatch(item.id)}
              className="h-7 font-mono text-xs"
            >
              {item.relativePath}:L{item.startLine}-{item.endLine}
            </Button>
          ))}
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 font-mono text-sm">
                <FileCode2 className="h-4 w-4 text-cyan-400" />
                {patch.relativePath} (L{patch.startLine}–L{patch.endLine})
              </CardTitle>
              <CardDescription className="mt-1 text-xs">{patch.explanation}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PatchStatusBadge status={patch.validationStatus} />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={validateMutation.isPending}
                onClick={() => validateMutation.mutate(patch.id)}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${validateMutation.isPending ? "animate-spin" : ""}`}
                />
                Re-validate
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-2 rounded-md border border-border bg-secondary/30 p-3 text-xs sm:grid-cols-3">
            <div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Validation Message
              </span>
              <p className="mt-0.5 text-foreground">{patch.validationMessage}</p>
            </div>
            <div>
              <span className="font-mono text-[11px] text-muted-foreground">
                Tree-sitter Syntax
              </span>
              <p className="mt-0.5 font-mono text-foreground">
                {!patch.syntaxChecked
                  ? "Not checked / N/A"
                  : patch.syntaxValid
                    ? "Valid syntax (non-runtime)"
                    : "Syntax errors detected"}
              </p>
            </div>
            <div>
              <span className="font-mono text-[11px] text-muted-foreground">Source SHA-256</span>
              <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                {patch.originalContentHash}
              </p>
            </div>
          </div>

          {validateMutation.error && (
            <p className="text-xs text-red-400">
              {validateMutation.error instanceof ApiClientError
                ? validateMutation.error.message
                : "Patch validation failed."}
            </p>
          )}

          {isStaleOrRejected ? (
            <div className="rounded-md border border-red-500/40 bg-red-950/20 p-4 text-xs text-red-200">
              <p className="font-semibold">
                {patch.validationStatus === "STALE"
                  ? "Patch cannot be presented as applicable because the underlying file changed or was removed (STALE)."
                  : "Patch was rejected by safety guardrails."}
              </p>
              <p className="mt-1 text-red-200/80">{patch.validationMessage}</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <div className="inline-flex rounded-md border border-border bg-secondary/40 p-0.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === "split" ? "default" : "ghost"}
                    className="h-7 px-3 text-xs"
                    onClick={() => setViewMode("split")}
                  >
                    Side-by-Side
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === "unified" ? "default" : "ghost"}
                    className="h-7 px-3 text-xs"
                    onClick={() => setViewMode("unified")}
                  >
                    Unified Diff
                  </Button>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground">
                  Status: NOT APPLIED
                </span>
              </div>

              {viewMode === "split" ? (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div className="overflow-hidden rounded-md border border-red-500/30 bg-background">
                    <div className="border-b border-red-500/20 bg-red-950/20 px-3 py-1.5 font-mono text-[11px] font-medium text-red-300">
                      Original (L{patch.startLine}–L{patch.endLine})
                    </div>
                    <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-5">
                      {originalLines.map((line, index) => (
                        <div key={index} className="flex gap-3 bg-red-950/10 px-1">
                          <span className="w-8 shrink-0 select-none text-right text-muted-foreground">
                            {patch.startLine + index}
                          </span>
                          <span className="whitespace-pre text-red-200">{line}</span>
                        </div>
                      ))}
                    </pre>
                  </div>

                  <div className="overflow-hidden rounded-md border border-emerald-500/30 bg-background">
                    <div className="border-b border-emerald-500/20 bg-emerald-950/20 px-3 py-1.5 font-mono text-[11px] font-medium text-emerald-300">
                      Proposed Replacement (Not Applied)
                    </div>
                    <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-5">
                      {proposedLines.map((line, index) => (
                        <div key={index} className="flex gap-3 bg-emerald-950/10 px-1">
                          <span className="w-8 shrink-0 select-none text-right text-muted-foreground">
                            {patch.startLine + index}
                          </span>
                          <span className="whitespace-pre text-emerald-200">{line}</span>
                        </div>
                      ))}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="overflow-hidden rounded-md border border-border bg-background">
                  <div className="border-b border-border bg-secondary/40 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
                    Unified Diff
                  </div>
                  <pre className="max-h-96 overflow-auto p-3 font-mono text-xs leading-5">
                    {patch.unifiedDiff.split("\n").map((line, index) => {
                      const cls =
                        line.startsWith("+") && !line.startsWith("+++")
                          ? "bg-emerald-950/25 text-emerald-200"
                          : line.startsWith("-") && !line.startsWith("---")
                            ? "bg-red-950/25 text-red-200"
                            : line.startsWith("@@")
                              ? "text-cyan-300"
                              : "text-muted-foreground";
                      return (
                        <div key={index} className={`whitespace-pre px-1 ${cls}`}>
                          {line}
                        </div>
                      );
                    })}
                  </pre>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
