"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { githubImportSchema, type GithubImportInput } from "@reposentinel/shared";
import {
  AlertCircle,
  CheckCircle2,
  FileArchive,
  GitBranch,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useImportGithubMutation, useUploadZipMutation } from "@/hooks/use-repositories";
import { ApiClientError } from "@/lib/api-client";
import { formatBytes } from "./status-badge";

type ActiveTab = "zip" | "github";

interface AddRepositoryPanelProps {
  onRepositoryQueued?: (repositoryId: string) => void;
}

export function AddRepositoryPanel({ onRepositoryQueued }: AddRepositoryPanelProps) {
  const [activeTab, setActiveTab] = React.useState<ActiveTab>("zip");

  // ZIP upload state
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [zipName, setZipName] = React.useState("");
  const [zipDescription, setZipDescription] = React.useState("");
  const [isDragging, setIsDragging] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<number>(0);
  const [zipError, setZipError] = React.useState<string | null>(null);
  const [zipSuccess, setZipSuccess] = React.useState<string | null>(null);

  const uploadZipMutation = useUploadZipMutation();
  const importGithubMutation = useImportGithubMutation();

  const [githubError, setGithubError] = React.useState<string | null>(null);
  const [githubSuccess, setGithubSuccess] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset: resetGithubForm,
    formState: { errors: githubErrors },
  } = useForm<GithubImportInput>({
    resolver: zodResolver(githubImportSchema),
    defaultValues: {
      githubUrl: "",
      name: "",
      description: "",
    },
  });

  const handleSelectFile = (file: File | null) => {
    setZipError(null);
    setZipSuccess(null);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!file.name.toLowerCase().endsWith(".zip")) {
      setZipError("Please select a .zip repository archive.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  };

  const handleZipSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setZipError(null);
    setZipSuccess(null);

    if (!selectedFile) {
      setZipError("Select or drop a .zip archive before uploading.");
      return;
    }

    setUploadProgress(0);
    try {
      const created = await uploadZipMutation.mutateAsync({
        file: selectedFile,
        name: zipName.trim() || undefined,
        description: zipDescription.trim() || undefined,
        onProgress: (percent) => setUploadProgress(percent),
      });

      setZipSuccess(`Queued '${created.name}' for safe extraction and file discovery.`);
      setSelectedFile(null);
      setZipName("");
      setZipDescription("");
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      onRepositoryQueued?.(created.id);
    } catch (error) {
      setUploadProgress(0);
      if (error instanceof ApiClientError) {
        setZipError(error.message);
      } else {
        setZipError("Failed to upload ZIP archive. Please try again.");
      }
    }
  };

  const handleGithubSubmit = async (values: GithubImportInput) => {
    setGithubError(null);
    setGithubSuccess(null);

    try {
      const created = await importGithubMutation.mutateAsync({
        githubUrl: values.githubUrl,
        name: values.name?.trim() || undefined,
        description: values.description?.trim() || undefined,
      });

      setGithubSuccess(`Queued '${created.fullName}' for public GitHub archive import.`);
      resetGithubForm();
      onRepositoryQueued?.(created.id);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setGithubError(error.message);
      } else {
        setGithubError("Failed to queue GitHub repository import. Please try again.");
      }
    }
  };

  return (
    <Card className="border-border bg-card/80">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-sm font-semibold">Add Repository</CardTitle>
            <CardDescription>
              Upload a local ZIP archive or import a public GitHub repository for asynchronous file
              discovery.
            </CardDescription>
          </div>

          <div
            role="tablist"
            aria-label="Repository ingestion method"
            className="inline-flex rounded-md border border-border bg-[#070b12] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "zip"}
              onClick={() => setActiveTab("zip")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "zip"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <FileArchive className="h-3.5 w-3.5" />
              Upload ZIP
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "github"}
              onClick={() => setActiveTab("github")}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "github"
                  ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              Import GitHub
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {activeTab === "zip" ? (
          <form onSubmit={handleZipSubmit} className="space-y-4">
            {zipError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{zipError}</span>
              </div>
            )}

            {zipSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{zipSuccess}</span>
              </div>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files[0] ?? null;
                handleSelectFile(dropped);
              }}
              className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-6 text-center transition-colors ${
                isDragging
                  ? "border-emerald-400 bg-emerald-500/10"
                  : "border-border bg-[#070b12]/80 hover:border-slate-600"
              }`}
            >
              <Upload className="h-6 w-6 text-emerald-400" />
              <p className="mt-2 text-xs font-medium text-foreground">
                Drag and drop a <span className="font-mono text-emerald-300">.zip</span> archive
                here, or browse your filesystem
              </p>
              <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                Symlinks, traversal paths, binary artifacts, and ZIP bombs are automatically
                rejected.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => handleSelectFile(e.target.files?.[0] ?? null)}
              />

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadZipMutation.isPending}
              >
                Select ZIP file
              </Button>

              {selectedFile && (
                <div className="mt-3 flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">
                  <FileArchive className="h-3.5 w-3.5" />
                  <span className="font-mono">{selectedFile.name}</span>
                  <span className="font-mono text-emerald-300/80">
                    ({formatBytes(selectedFile.size)})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectFile(null)}
                    className="ml-1 rounded p-0.5 hover:bg-emerald-500/20"
                    aria-label="Clear selected ZIP file"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {uploadZipMutation.isPending && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                  <span>Uploading archive...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="zip-repo-name">Display Name (optional)</Label>
                <Input
                  id="zip-repo-name"
                  placeholder="Defaults to archive filename"
                  value={zipName}
                  onChange={(e) => setZipName(e.target.value)}
                  disabled={uploadZipMutation.isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zip-repo-desc">Description (optional)</Label>
                <Input
                  id="zip-repo-desc"
                  placeholder="Short repository summary"
                  value={zipDescription}
                  onChange={(e) => setZipDescription(e.target.value)}
                  disabled={uploadZipMutation.isPending}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={uploadZipMutation.isPending || !selectedFile}>
                {uploadZipMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    Upload &amp; Ingest ZIP
                  </>
                )}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmit(handleGithubSubmit)} className="space-y-4" noValidate>
            {githubError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{githubError}</span>
              </div>
            )}

            {githubSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{githubSuccess}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="github-url">Public GitHub Repository URL</Label>
              <Input
                id="github-url"
                type="url"
                placeholder="https://github.com/owner/repository or .../tree/branch"
                aria-invalid={Boolean(githubErrors.githubUrl)}
                {...register("githubUrl")}
              />
              {githubErrors.githubUrl ? (
                <p className="text-[11px] text-red-400">{githubErrors.githubUrl.message}</p>
              ) : (
                <p className="font-mono text-[10px] text-muted-foreground">
                  Only public HTTPS GitHub repository URLs are accepted. Private repositories
                  require a later phase.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="github-name">Custom Name (optional)</Label>
                <Input
                  id="github-name"
                  placeholder="Defaults to GitHub repository name"
                  aria-invalid={Boolean(githubErrors.name)}
                  {...register("name")}
                />
                {githubErrors.name && (
                  <p className="text-[11px] text-red-400">{githubErrors.name.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="github-desc">Description (optional)</Label>
                <Input
                  id="github-desc"
                  placeholder="Defaults to GitHub description"
                  aria-invalid={Boolean(githubErrors.description)}
                  {...register("description")}
                />
                {githubErrors.description && (
                  <p className="text-[11px] text-red-400">{githubErrors.description.message}</p>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={importGithubMutation.isPending}>
                {importGithubMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Queueing import...
                  </>
                ) : (
                  <>
                    <GitBranch className="h-4 w-4" />
                    Import Public Repository
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
