"use client";

import { ArrowDownLeft, ArrowUpRight, Code2, Layers, Waypoints } from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useFileCodeIntelligenceQuery, useFileImpactQuery } from "@/hooks/use-code-intelligence";

interface FileInspectorPanelProps {
  repositoryId: string;
  fileId: string | null;
  onSelectFile?: (fileId: string) => void;
}

export function FileInspectorPanel({
  repositoryId,
  fileId,
  onSelectFile,
}: FileInspectorPanelProps) {
  const fileIntelQuery = useFileCodeIntelligenceQuery(repositoryId, fileId);
  const impactQuery = useFileImpactQuery(repositoryId, fileId);

  if (!fileId) {
    return (
      <EmptyState
        icon={<Code2 className="h-5 w-5" />}
        title="No file selected"
        description="Select a module in the dependency graph, symbol explorer, or circular dependency list to inspect its symbols, imports, and blast-radius impact."
      />
    );
  }

  if (fileIntelQuery.isLoading || impactQuery.isLoading) {
    return <LoadingState label="Loading file symbols and impact graph..." />;
  }

  if (fileIntelQuery.isError || !fileIntelQuery.data) {
    return (
      <ErrorState
        title="Failed to load file details"
        description={
          fileIntelQuery.error instanceof Error
            ? fileIntelQuery.error.message
            : "Unable to inspect selected file."
        }
        onRetry={() => {
          void fileIntelQuery.refetch();
        }}
      />
    );
  }

  const { file, symbols, dependencies } = fileIntelQuery.data;
  const impact = impactQuery.data;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="font-mono text-sm text-emerald-300">
              {file.relativePath}
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Badge variant="cyan">{file.language}</Badge>
              <Badge variant="secondary">{file.lineCount ?? 0} lines</Badge>
              <Badge variant="secondary">{symbols.length} symbols</Badge>
            </div>
          </div>
          <CardDescription>
            AST declarations, outgoing imports, and dependency impact traversal.
          </CardDescription>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Direct & Transitive Dependents (Impact) */}
          <div className="rounded-md border border-border bg-[#070b12] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Layers className="h-3.5 w-3.5 text-cyan-400" />
                Impact: Dependents (Who imports this file)
              </span>
              <Badge variant="cyan">{impact?.transitiveDependents.length ?? 0} transitive</Badge>
            </div>

            {!impact || impact.transitiveDependents.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No internal repository modules import this file.
              </p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {impact.transitiveDependents.map((dep) => (
                  <button
                    key={dep.fileId}
                    type="button"
                    onClick={() => onSelectFile?.(dep.fileId)}
                    className="flex w-full items-center justify-between rounded border border-border/70 bg-card/60 px-2.5 py-1.5 text-left text-[11px] hover:border-cyan-500/40 cursor-pointer"
                  >
                    <span className="truncate font-mono text-slate-200">{dep.relativePath}</span>
                    <Badge variant={dep.depth === 1 ? "default" : "secondary"}>
                      {dep.depth === 1 ? "direct" : `hop ${dep.depth}`}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Direct & Transitive Dependencies */}
          <div className="rounded-md border border-border bg-[#070b12] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Waypoints className="h-3.5 w-3.5 text-emerald-400" />
                Dependencies (What this file imports)
              </span>
              <Badge variant="default">{impact?.transitiveDependencies.length ?? 0} internal</Badge>
            </div>

            {!impact || impact.transitiveDependencies.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No resolved internal module dependencies.
              </p>
            ) : (
              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {impact.transitiveDependencies.map((dep) => (
                  <button
                    key={dep.fileId}
                    type="button"
                    onClick={() => onSelectFile?.(dep.fileId)}
                    className="flex w-full items-center justify-between rounded border border-border/70 bg-card/60 px-2.5 py-1.5 text-left text-[11px] hover:border-emerald-500/40 cursor-pointer"
                  >
                    <span className="truncate font-mono text-slate-200">{dep.relativePath}</span>
                    <Badge variant={dep.depth === 1 ? "default" : "secondary"}>
                      {dep.depth === 1 ? "direct" : `hop ${dep.depth}`}
                    </Badge>
                  </button>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Declared Symbols in File */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ArrowDownLeft className="h-4 w-4 text-emerald-400" />
            <span>Declared Symbols ({symbols.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {symbols.length === 0 ? (
            <p className="text-xs text-muted-foreground">No symbols extracted for this file.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-[#070b12] font-mono text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Qualified Name</th>
                    <th className="px-3 py-2">Kind</th>
                    <th className="px-3 py-2">Lines</th>
                    <th className="px-3 py-2">Exported</th>
                    <th className="px-3 py-2">Signature</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {symbols.map((sym) => (
                    <tr key={sym.id} className="hover:bg-secondary/40">
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-100">
                        {sym.qualifiedName}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="cyan">{sym.kind}</Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        L{sym.startLine}:{sym.startColumn}–{sym.endLine}
                      </td>
                      <td className="px-3 py-2">
                        {sym.exported ? (
                          <Badge variant="default">
                            {sym.isDefaultExport ? "default" : "exported"}
                          </Badge>
                        ) : (
                          <Badge variant="secondary">internal</Badge>
                        )}
                      </td>
                      <td className="max-w-xs truncate px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {sym.signature ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Outgoing Import Statements */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <ArrowUpRight className="h-4 w-4 text-cyan-400" />
            <span>Import &amp; Re-export Statements ({dependencies.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {dependencies.length === 0 ? (
            <p className="text-xs text-muted-foreground">No import declarations in this file.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-[#070b12] font-mono text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Specifier</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Resolved Target</th>
                    <th className="px-3 py-2">Names</th>
                    <th className="px-3 py-2">Line</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dependencies.map((dep) => (
                    <tr key={dep.id} className="hover:bg-secondary/40">
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-200">
                        {dep.rawSpecifier}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={
                            dep.resolutionStatus === "INTERNAL_RESOLVED"
                              ? "default"
                              : dep.resolutionStatus === "EXTERNAL_PACKAGE"
                                ? "cyan"
                                : dep.resolutionStatus === "UNRESOLVED"
                                  ? "warning"
                                  : "secondary"
                          }
                        >
                          {dep.resolutionStatus}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {dep.targetFileId && dep.targetPath ? (
                          <button
                            type="button"
                            onClick={() => onSelectFile?.(dep.targetFileId!)}
                            className="text-emerald-300 hover:underline cursor-pointer"
                          >
                            {dep.targetPath}
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        {dep.importedNames.length > 0 ? dep.importedNames.join(", ") : "—"}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">
                        L{dep.startLine}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
