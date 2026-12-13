"use client";

import * as React from "react";
import type { ChangeImpactInput } from "@reposentinel/shared";
import {
  Activity,
  AlertTriangle,
  FlaskConical,
  GitBranch,
  Layers,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useRepositorySymbolsQuery } from "@/hooks/use-code-intelligence";
import { useChangeImpactAnalysisQuery } from "@/hooks/use-code-review";
import { useRepositoryFilesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

function ImpactRiskBadge({ level }: { level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" }) {
  switch (level) {
    case "CRITICAL":
      return <Badge variant="destructive">CRITICAL RISK</Badge>;
    case "HIGH":
      return <Badge variant="warning">HIGH RISK</Badge>;
    case "MEDIUM":
      return <Badge variant="cyan">MEDIUM RISK</Badge>;
    case "LOW":
      return <Badge variant="default">LOW RISK</Badge>;
  }
}

export function ChangeImpactPanel({
  repositoryId,
  initialFileId,
  initialSymbolId,
}: {
  repositoryId: string;
  initialFileId?: string;
  initialSymbolId?: string;
}) {
  const [selectedFileId, setSelectedFileId] = React.useState<string>(initialFileId ?? "");
  const [selectedSymbolId, setSelectedSymbolId] = React.useState<string>(initialSymbolId ?? "");
  const [submittedInput, setSubmittedInput] = React.useState<ChangeImpactInput | null>(() => {
    if (initialSymbolId) return { symbolId: initialSymbolId, fileId: initialFileId };
    if (initialFileId) return { fileId: initialFileId };
    return null;
  });

  const filesQuery = useRepositoryFilesQuery(
    repositoryId,
    { page: 1, limit: 100, analyzableOnly: true },
    Boolean(repositoryId),
  );

  const files = React.useMemo(() => filesQuery.data?.items ?? [], [filesQuery.data]);
  const effectiveFileId = selectedFileId || files[0]?.id || "";
  const selectedFilePath = React.useMemo(
    () => files.find((f) => f.id === effectiveFileId)?.relativePath ?? undefined,
    [files, effectiveFileId],
  );

  const symbolsQuery = useRepositorySymbolsQuery(
    repositoryId,
    {
      page: 1,
      limit: 100,
      filePath: selectedFilePath,
    },
    Boolean(repositoryId) && Boolean(selectedFilePath),
  );

  const symbols = React.useMemo(() => symbolsQuery.data?.items ?? [], [symbolsQuery.data]);

  const activeImpactInput = React.useMemo<ChangeImpactInput | null>(
    () => submittedInput ?? (effectiveFileId ? { fileId: effectiveFileId } : null),
    [submittedInput, effectiveFileId],
  );

  const impactQuery = useChangeImpactAnalysisQuery(
    repositoryId,
    activeImpactInput,
    Boolean(activeImpactInput),
  );

  const handleAnalyze = (event: React.FormEvent) => {
    event.preventDefault();
    if (!effectiveFileId && !selectedSymbolId) return;
    setSubmittedInput({
      fileId: effectiveFileId || undefined,
      symbolId: selectedSymbolId || undefined,
    });
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GitBranch className="h-4 w-4 text-cyan-400" />
            Change Impact Analysis
          </CardTitle>
          <CardDescription>
            Select a file or AST symbol to inspect direct/transitive dependents, dependency cycles,
            security findings in affected modules, relevant test files, and an estimated change risk
            score.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleAnalyze} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="impact-file">
                Target File
              </label>
              <select
                id="impact-file"
                value={effectiveFileId}
                onChange={(e) => {
                  setSelectedFileId(e.target.value);
                  setSelectedSymbolId("");
                }}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-cyan-500"
              >
                <option value="">Select a file...</option>
                {files.map((file) => (
                  <option key={file.id} value={file.id}>
                    {file.relativePath}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="impact-symbol">
                Optional Target Symbol
              </label>
              <select
                id="impact-symbol"
                value={selectedSymbolId}
                onChange={(e) => setSelectedSymbolId(e.target.value)}
                disabled={!effectiveFileId || symbols.length === 0}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-60"
              >
                <option value="">Entire file</option>
                {symbols.map((sym) => (
                  <option key={sym.id} value={sym.id}>
                    {sym.kind}: {sym.qualifiedName || sym.name} (L{sym.startLine})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <Button
                type="submit"
                disabled={(!effectiveFileId && !selectedSymbolId) || impactQuery.isFetching}
                className="w-full md:w-auto"
              >
                <Activity className="h-3.5 w-3.5" />
                Analyze Impact
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {impactQuery.isLoading ? (
        <LoadingState label="Computing dependency impact & deterministic risk breakdown..." />
      ) : impactQuery.error ? (
        <ErrorState
          title="Change impact analysis failed"
          description={
            impactQuery.error instanceof ApiClientError
              ? impactQuery.error.message
              : "Could not compute change impact. Ensure code intelligence has run."
          }
          onRetry={() => void impactQuery.refetch()}
        />
      ) : !impactQuery.data ? (
        <EmptyState
          icon={<GitBranch className="h-5 w-5" />}
          title="Select a file or symbol"
          description="Choose a repository file above to compute blast radius and estimated change risk."
        />
      ) : (
        <>
          <Card className="border-cyan-500/30 bg-card/70">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="font-mono text-sm">
                    Target: {impactQuery.data.targetFile.relativePath}
                    {impactQuery.data.targetSymbol
                      ? ` :: ${impactQuery.data.targetSymbol.qualifiedName}`
                      : ""}
                  </CardTitle>
                  <CardDescription className="mt-1 text-xs">
                    {impactQuery.data.impactRisk.formulaDescription}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-mono text-2xl font-bold text-foreground">
                      {impactQuery.data.impactRisk.score}
                      <span className="text-xs font-normal text-muted-foreground">/100</span>
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      ESTIMATED RISK
                    </div>
                  </div>
                  <ImpactRiskBadge level={impactQuery.data.impactRisk.level} />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
                <strong className="text-foreground">Disclaimer:</strong>{" "}
                {impactQuery.data.impactRisk.disclaimer}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {impactQuery.data.impactRisk.breakdown.map((item) => (
                  <div
                    key={item.factor}
                    className="rounded-md border border-border bg-background/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{item.factor}</span>
                      <span className="font-mono font-semibold text-cyan-400">
                        +{item.points} pts
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">{item.description}</p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Layers className="h-4 w-4 text-cyan-400" />
                  Direct Dependents ({impactQuery.data.directDependents.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs">
                {impactQuery.data.directDependents.length === 0 ? (
                  <p className="text-muted-foreground">
                    No internal modules directly import this target.
                  </p>
                ) : (
                  impactQuery.data.directDependents.map((node) => (
                    <div
                      key={node.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{node.relativePath}</span>
                      <Badge variant="secondary">{node.language}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <RefreshCw className="h-4 w-4 text-amber-400" />
                  Transitive Dependents ({impactQuery.data.transitiveDependents.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-64 space-y-1.5 overflow-auto text-xs">
                {impactQuery.data.transitiveDependents.length === 0 ? (
                  <p className="text-muted-foreground">No transitive dependents identified.</p>
                ) : (
                  impactQuery.data.transitiveDependents.map((node) => (
                    <div
                      key={node.fileId}
                      className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1.5 font-mono"
                    >
                      <span className="truncate">{node.relativePath}</span>
                      <span className="text-[11px] text-muted-foreground">depth {node.depth}</span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <ShieldAlert className="h-4 w-4 text-red-400" />
                  Security Findings in Affected Files (
                  {impactQuery.data.affectedSecurityFindings.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-64 space-y-2 overflow-auto text-xs">
                {impactQuery.data.affectedSecurityFindings.length === 0 ? (
                  <p className="text-muted-foreground">
                    No security scan findings in affected files.
                  </p>
                ) : (
                  impactQuery.data.affectedSecurityFindings.map((finding) => (
                    <div key={finding.id} className="rounded border border-border/70 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">{finding.title}</span>
                        <Badge
                          variant={
                            finding.severity === "CRITICAL" || finding.severity === "HIGH"
                              ? "destructive"
                              : "warning"
                          }
                        >
                          {finding.severity}
                        </Badge>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {finding.relativePath}:L{finding.startLine} · {finding.status}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FlaskConical className="h-4 w-4 text-emerald-400" />
                  Relevant Tests & Dependency Cycles
                </CardTitle>
              </CardHeader>
              <CardContent className="max-h-64 space-y-3 overflow-auto text-xs">
                <div>
                  <div className="mb-1 font-mono text-[11px] text-muted-foreground">
                    Evidence-Identified Test Files ({impactQuery.data.relevantTestFiles.length})
                  </div>
                  {impactQuery.data.relevantTestFiles.length === 0 ? (
                    <p className="text-muted-foreground">
                      No linked test files reliably identified.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {impactQuery.data.relevantTestFiles.map((tf) => (
                        <div
                          key={tf.fileId}
                          className="flex items-center justify-between rounded border border-border/70 px-2.5 py-1 font-mono"
                        >
                          <span className="truncate">{tf.relativePath}</span>
                          <Badge variant="secondary" className="text-[10px]">
                            {tf.matchBasis === "IMPORT_GRAPH" ? "IMPORT GRAPH" : "FILENAME"}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-1 font-mono text-[11px] text-muted-foreground">
                    Cycles Involving Target ({impactQuery.data.cyclesInvolvingTarget.length})
                  </div>
                  {impactQuery.data.cyclesInvolvingTarget.length === 0 ? (
                    <p className="text-muted-foreground">
                      No circular dependency cycles involve this file.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {impactQuery.data.cyclesInvolvingTarget.map((cycle) => (
                        <div
                          key={cycle.id}
                          className="rounded border border-amber-500/30 bg-amber-950/15 p-2 font-mono text-[11px] text-amber-200"
                        >
                          <div className="flex items-center gap-1 font-semibold">
                            <AlertTriangle className="h-3 w-3" />
                            Cycle length {cycle.length}
                          </div>
                          <p className="mt-1">
                            {cycle.files.map((f) => f.relativePath).join(" → ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
