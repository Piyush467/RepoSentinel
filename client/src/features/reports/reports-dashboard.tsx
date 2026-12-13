"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { ReportFormat, ReportType } from "@reposentinel/shared";
import { CheckCircle2, Download, FileText, ShieldCheck } from "lucide-react";
import { ErrorState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useGenerateReportMutation } from "@/hooks/use-analytics";
import { useRepositoriesQuery } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";

const REPORT_TYPES: Array<{
  value: ReportType;
  label: string;
  description: string;
  requiresRepoForPdf?: boolean;
  csvOnly?: boolean;
}> = [
  {
    value: "COMBINED_INTELLIGENCE",
    label: "Combined Repository Intelligence Report",
    description:
      "Executive health breakdown, code composition, AST dependencies, static security findings, AI reviews, refactoring advice, methodology, and limitations.",
    requiresRepoForPdf: true,
  },
  {
    value: "REPOSITORY_HEALTH",
    label: "Repository Health Report",
    description:
      "Composite 0–100 health score (or 'Not enough data'), factor deductions, coverage %, and pipeline history.",
    requiresRepoForPdf: true,
  },
  {
    value: "SECURITY",
    label: "Security Posture & Findings Report",
    description:
      "Deduplicated ScanFinding summary (Semgrep, secrets, OSV CVEs, quality) across one repository or all owned repositories.",
  },
  {
    value: "AI_CODE_REVIEW",
    label: "AI Code Review Report",
    description:
      "Review sessions, verified findings, refactoring recommendations, and patch safety summaries.",
  },
  {
    value: "REFACTORING_RECOMMENDATIONS",
    label: "Refactoring Recommendations Export (CSV)",
    description:
      "Structured CSV table of persisted refactoring opportunities, risk levels, and affected files.",
    csvOnly: true,
  },
];

export function ReportsDashboard() {
  const searchParams = useSearchParams();
  const initialRepoId = searchParams.get("repoId") ?? "";

  const reposQuery = useRepositoriesQuery();
  const repositories = React.useMemo(() => reposQuery.data ?? [], [reposQuery.data]);

  const [reportType, setReportType] = React.useState<ReportType>("COMBINED_INTELLIGENCE");
  const [format, setFormat] = React.useState<ReportFormat>("PDF");
  const [selectedRepoId, setSelectedRepoId] = React.useState<string>(initialRepoId);
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [lastDownloadedFilename, setLastDownloadedFilename] = React.useState<string | null>(null);

  const selectedConfig = REPORT_TYPES.find((r) => r.value === reportType)!;
  const effectiveFormat: ReportFormat = selectedConfig.csvOnly ? "CSV" : format;
  const effectiveRepoId =
    selectedRepoId ||
    (effectiveFormat === "PDF" && selectedConfig.requiresRepoForPdf
      ? (repositories[0]?.id ?? "")
      : "");

  const dateInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const missingRequiredRepo =
    effectiveFormat === "PDF" && Boolean(selectedConfig.requiresRepoForPdf) && !effectiveRepoId;

  const generateMutation = useGenerateReportMutation();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dateInvalid || missingRequiredRepo) return;
    setLastDownloadedFilename(null);
    const filename = await generateMutation.mutateAsync({
      reportType,
      format: effectiveFormat,
      repositoryId: effectiveRepoId || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
    });
    setLastDownloadedFilename(filename);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Badge variant="cyan" className="font-mono text-[10px]">
          PART 10 · REPORTS &amp; EXPORTS
        </Badge>
        <h1 className="mt-1 text-xl font-semibold text-foreground">
          Technical Intelligence Reports (PDF &amp; CSV)
        </h1>
        <p className="text-xs text-muted-foreground">
          Generate owner-scoped PDF executive reports and formula-safe CSV exports directly from
          persisted RepoSentinel analytics.
        </p>
      </div>

      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 px-4 py-3 text-xs text-emerald-100">
        <div className="flex items-center gap-2 font-semibold text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
          Export Security &amp; Data Hygiene Guarantees
        </div>
        <p className="mt-1 text-emerald-200/85">
          Reports enforce strict repository ownership, omit raw private source code and credential
          values, sanitize spreadsheets against formula injection (=, +, -, @), and cap tabular
          exports at 500 rows per file.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-cyan-400" />
            Configure Report Export
          </CardTitle>
          <CardDescription className="text-xs">
            Choose report template, scope, date window, and export format.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="font-mono text-xs text-muted-foreground" htmlFor="report-type">
                Report Type
              </label>
              <select
                id="report-type"
                value={reportType}
                onChange={(e) => {
                  const next = e.target.value as ReportType;
                  setReportType(next);
                  if (next === "REFACTORING_RECOMMENDATIONS") setFormat("CSV");
                }}
                className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs"
              >
                {REPORT_TYPES.map((rt) => (
                  <option key={rt.value} value={rt.value}>
                    {rt.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{selectedConfig.description}</p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="font-mono text-xs text-muted-foreground" htmlFor="report-repo">
                  Repository Scope
                </label>
                <select
                  id="report-repo"
                  value={effectiveRepoId}
                  onChange={(e) => setSelectedRepoId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs"
                >
                  {!(effectiveFormat === "PDF" && selectedConfig.requiresRepoForPdf) && (
                    <option value="">All Owned Repositories</option>
                  )}
                  {repositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-mono text-xs text-muted-foreground" htmlFor="report-format">
                  Export Format
                </label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={effectiveFormat === "PDF" ? "default" : "outline"}
                    disabled={Boolean(selectedConfig.csvOnly)}
                    onClick={() => setFormat("PDF")}
                    className="flex-1"
                  >
                    PDF Document
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={effectiveFormat === "CSV" ? "default" : "outline"}
                    onClick={() => setFormat("CSV")}
                    className="flex-1"
                  >
                    CSV Table
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="font-mono text-xs text-muted-foreground" htmlFor="report-from">
                  Optional From Date
                </label>
                <Input
                  id="report-from"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label className="font-mono text-xs text-muted-foreground" htmlFor="report-to">
                  Optional To Date
                </label>
                <Input
                  id="report-to"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
            </div>

            {dateInvalid && (
              <p className="text-xs text-red-400">
                From Date must be earlier than or equal to To Date.
              </p>
            )}
            {missingRequiredRepo && (
              <p className="text-xs text-amber-300">
                Select or import a repository before generating a single-repository PDF report.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                type="submit"
                disabled={generateMutation.isPending || dateInvalid || missingRequiredRepo}
              >
                <Download className="h-4 w-4" />
                {generateMutation.isPending
                  ? "Generating Report..."
                  : `Generate & Download ${effectiveFormat}`}
              </Button>
            </div>
          </form>

          {generateMutation.error && (
            <div className="mt-4">
              <ErrorState
                title="Report generation failed"
                description={
                  generateMutation.error instanceof ApiClientError
                    ? generateMutation.error.message
                    : "Unable to generate report export."
                }
              />
            </div>
          )}

          {lastDownloadedFilename && (
            <div className="mt-4 flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>
                Downloaded <span className="font-mono font-semibold">{lastDownloadedFilename}</span>
              </span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
