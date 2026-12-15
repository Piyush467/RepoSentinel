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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

      setZipSuccess(`Queued '${created.name}' for analysis.`);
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

      setGithubSuccess(`Queued '${created.fullName}' for import.`);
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
    <Card className="bg-subtle">
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">Add a repository</CardTitle>
        <div
          role="tablist"
          aria-label="Repository source"
          className="mt-2 flex rounded-xl bg-muted p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "zip"}
            onClick={() => setActiveTab("zip")}
            className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors ${
              activeTab === "zip"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileArchive className="h-4 w-4" />
            Upload ZIP
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "github"}
            onClick={() => setActiveTab("github")}
            className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors ${
              activeTab === "github"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <GitBranch className="h-4 w-4" />
            From GitHub
          </button>
        </div>
      </CardHeader>

      <CardContent>
        {activeTab === "zip" ? (
          <form onSubmit={handleZipSubmit} className="space-y-4">
            {zipError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/8 px-3 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <span>{zipError}</span>
              </div>
            )}

            {zipSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-success/30 bg-success/8 px-3 py-2.5 text-xs text-success"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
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
              className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-8 text-center transition-colors ${
                isDragging
                  ? "border-primary bg-primary/8"
                  : "border-border-strong bg-card hover:border-primary/50"
              }`}
            >
              <Upload className="h-6 w-6 text-primary" />
              <p className="mt-3 text-sm font-semibold">Drop your .zip here</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Unsafe paths, binaries and oversized archives are rejected.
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
                <div className="mt-3 flex items-center gap-2 rounded-md border border-success/30 bg-success/8 px-3 py-1.5 text-xs text-success">
                  <FileArchive className="h-3.5 w-3.5" />
                  <span className="">{selectedFile.name}</span>
                  <span className="text-success">({formatBytes(selectedFile.size)})</span>
                  <button
                    type="button"
                    onClick={() => handleSelectFile(null)}
                    className="ml-1 rounded p-0.5 hover:bg-success/8"
                    aria-label="Clear selected ZIP file"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {uploadZipMutation.isPending && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Uploading…</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="zip-repo-name">Name (optional)</Label>
                <Input
                  id="zip-repo-name"
                  placeholder="Uses the file name"
                  value={zipName}
                  onChange={(e) => setZipName(e.target.value)}
                  disabled={uploadZipMutation.isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="zip-repo-desc">Description (optional)</Label>
                <Input
                  id="zip-repo-desc"
                  placeholder="What is it?"
                  value={zipDescription}
                  onChange={(e) => setZipDescription(e.target.value)}
                  disabled={uploadZipMutation.isPending}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                className="w-full"
                type="submit"
                disabled={uploadZipMutation.isPending || !selectedFile}
              >
                {uploadZipMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Uploading…
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    Upload and analyse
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
                className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/8 px-3 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <span>{githubError}</span>
              </div>
            )}

            {githubSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-success/30 bg-success/8 px-3 py-2.5 text-xs text-success"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>{githubSuccess}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="github-url">Public repository URL</Label>
              <Input
                id="github-url"
                type="url"
                placeholder="https://github.com/owner/repository"
                aria-invalid={Boolean(githubErrors.githubUrl)}
                {...register("githubUrl")}
              />
              {githubErrors.githubUrl ? (
                <p className="text-xs text-danger">{githubErrors.githubUrl.message}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Public repositories only. A /tree/branch link picks that branch.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="github-name">Name (optional)</Label>
                <Input
                  id="github-name"
                  placeholder="Uses the repository name"
                  aria-invalid={Boolean(githubErrors.name)}
                  {...register("name")}
                />
                {githubErrors.name && (
                  <p className="text-xs text-danger">{githubErrors.name.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="github-desc">Description (optional)</Label>
                <Input
                  id="github-desc"
                  placeholder="Uses the GitHub description"
                  aria-invalid={Boolean(githubErrors.description)}
                  {...register("description")}
                />
                {githubErrors.description && (
                  <p className="text-xs text-danger">{githubErrors.description.message}</p>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <Button className="w-full" type="submit" disabled={importGithubMutation.isPending}>
                {importGithubMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Importing…
                  </>
                ) : (
                  <>
                    <GitBranch className="h-4 w-4" />
                    Import and analyse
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
