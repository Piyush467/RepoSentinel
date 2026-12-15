"use client";

import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { ReportFormat, ReportType } from "@reposentinel/shared";
import { CheckCircle2, Download, FileText } from "lucide-react";
import { ErrorState } from "@/components/layout/state-views";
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
    label: "Everything",
    description:
      "Health, code structure, security findings, AI reviews and refactoring ideas, with notes on method and limits.",
    requiresRepoForPdf: true,
  },
  {
    value: "REPOSITORY_HEALTH",
    label: "Health",
    description: "The health score, what lowered it and how much has been analysed.",
    requiresRepoForPdf: true,
  },
  {
    value: "SECURITY",
    label: "Security findings",
    description: "Scan findings for one repository or all of them.",
  },
  {
    value: "AI_CODE_REVIEW",
    label: "AI reviews",
    description: "Past reviews, their findings and suggested fixes.",
  },
  {
    value: "REFACTORING_RECOMMENDATIONS",
    label: "Refactoring ideas (CSV)",
    description: "A table of ideas with risk level and affected files.",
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
      <PageHeader
        title="Reports"
        description="Export a PDF or CSV summary. Source code and secret values are left out."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-primary" />
            New report
          </CardTitle>
          <CardDescription className="text-xs">
            Pick what to include and the file format.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="report-type">
                Report
              </label>
              <select
                id="report-type"
                value={reportType}
                onChange={(e) => {
                  const next = e.target.value as ReportType;
                  setReportType(next);
                  if (next === "REFACTORING_RECOMMENDATIONS") setFormat("CSV");
                }}
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs"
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
                <label className="text-xs text-muted-foreground" htmlFor="report-repo">
                  Repository
                </label>
                <select
                  id="report-repo"
                  value={effectiveRepoId}
                  onChange={(e) => setSelectedRepoId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs"
                >
                  {!(effectiveFormat === "PDF" && selectedConfig.requiresRepoForPdf) && (
                    <option value="">All repositories</option>
                  )}
                  {repositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground" htmlFor="report-format">
                  Format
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
                    PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={effectiveFormat === "CSV" ? "default" : "outline"}
                    onClick={() => setFormat("CSV")}
                    className="flex-1"
                  >
                    CSV
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground" htmlFor="report-from">
                  From (optional)
                </label>
                <Input
                  id="report-from"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground" htmlFor="report-to">
                  To (optional)
                </label>
                <Input
                  id="report-to"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {dateInvalid && (
              <p className="text-xs text-danger">“From” must be on or before “To”.</p>
            )}
            {missingRequiredRepo && (
              <p className="text-xs text-warning">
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
                  ? "Generating…"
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
                    : "Please try again."
                }
              />
            </div>
          )}

          {lastDownloadedFilename && (
            <div className="mt-4 flex items-center gap-2 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
              <CheckCircle2 className="h-4 w-4 text-success" />
              <span>
                Downloaded <span className="font-semibold">{lastDownloadedFilename}</span>
              </span>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
