"use client";

import * as React from "react";
import Link from "next/link";
import type { ConversationMessageItem, MessageCitationItem } from "@reposentinel/shared";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  ExternalLink,
  FileCode2,
  FolderGit2,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  User as UserIcon,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRelativeDate } from "@/features/repositories/status-badge";
import {
  useConversationDetailQuery,
  useCreateConversationMutation,
  useDeleteConversationMutation,
  useRepositoryConversationsQuery,
  useSendAssistantMessageStream,
} from "@/hooks/use-assistant";
import { useRepositoryIndexingOverviewQuery } from "@/hooks/use-rag";
import { useRepositoryDetailQuery } from "@/hooks/use-repositories";

const EXAMPLE_QUESTIONS = [
  "Explain the authentication flow in this repository.",
  "Where is the JWT generated and verified?",
  "Explain the relationship between the two primary service or module files.",
  "What security findings or sensitive patterns exist in this codebase?",
];

function CitationChip({
  citation,
  repositoryId,
}: {
  citation: MessageCitationItem;
  repositoryId: string;
}) {
  const href = citation.fileId
    ? `/code-intelligence?repoId=${encodeURIComponent(repositoryId)}&fileId=${encodeURIComponent(citation.fileId)}&tab=file`
    : `/code-intelligence?repoId=${encodeURIComponent(repositoryId)}`;

  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-200 transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/20"
    >
      <span className="font-semibold text-emerald-300">[{citation.evidenceId}]</span>
      <FileCode2 className="h-3 w-3 shrink-0" />
      <span>
        {citation.relativePath}:{citation.startLine}-{citation.endLine}
      </span>
      {citation.symbolName && <span className="text-slate-300">· {citation.symbolName}</span>}
    </Link>
  );
}

export function RepositoryAssistantWorkspace({ repositoryId }: { repositoryId: string }) {
  const repoQuery = useRepositoryDetailQuery(repositoryId);
  const ragQuery = useRepositoryIndexingOverviewQuery(repositoryId, Boolean(repositoryId));
  const conversationsQuery = useRepositoryConversationsQuery(repositoryId, Boolean(repositoryId));

  const [selectedConversationId, setSelectedConversationId] = React.useState<string>("");
  const [selectedMessageId, setSelectedMessageId] = React.useState<string>("");
  const [questionInput, setQuestionInput] = React.useState("");
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = React.useState<string | null>(null);

  const conversations = React.useMemo(
    () => conversationsQuery.data ?? [],
    [conversationsQuery.data],
  );
  const activeConversationId =
    selectedConversationId && conversations.some((c) => c.id === selectedConversationId)
      ? selectedConversationId
      : (conversations[0]?.id ?? "");

  const conversationDetailQuery = useConversationDetailQuery(
    repositoryId,
    activeConversationId,
    Boolean(activeConversationId),
  );

  const createConversationMutation = useCreateConversationMutation(repositoryId);
  const deleteConversationMutation = useDeleteConversationMutation(repositoryId);
  const sendMessage = useSendAssistantMessageStream(repositoryId);

  const messages: ConversationMessageItem[] = React.useMemo(
    () => conversationDetailQuery.data?.messages ?? [],
    [conversationDetailQuery.data?.messages],
  );

  const assistantMessages = React.useMemo(
    () => messages.filter((m) => m.role === "ASSISTANT"),
    [messages],
  );

  const activeCitedMessage =
    assistantMessages.find((m) => m.id === selectedMessageId) ??
    assistantMessages[assistantMessages.length - 1] ??
    null;

  const submitQuestion = async (rawText: string) => {
    const content = rawText.trim();
    if (!content || sendMessage.isPending) return;

    setActionError(null);
    setLastFailedQuestion(null);

    try {
      let targetConvId = activeConversationId;
      if (!targetConvId) {
        const created = await createConversationMutation.mutateAsync({});
        targetConvId = created.id;
        setSelectedConversationId(created.id);
      }

      setQuestionInput("");
      const result = await sendMessage.mutateAsync({
        conversationId: targetConvId,
        input: { content },
      });
      setSelectedMessageId(result.assistantMessage.id);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setActionError("Generation cancelled before completion.");
      } else {
        setActionError(err instanceof Error ? err.message : "Failed to send message.");
        setLastFailedQuestion(content);
      }
    }
  };

  const handleNewConversation = async () => {
    setActionError(null);
    try {
      const created = await createConversationMutation.mutateAsync({});
      setSelectedConversationId(created.id);
      setSelectedMessageId("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to create conversation.");
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    setActionError(null);
    try {
      await deleteConversationMutation.mutateAsync(convId);
      if (selectedConversationId === convId) {
        setSelectedConversationId("");
        setSelectedMessageId("");
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Unable to delete conversation.");
    }
  };

  if (repoQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl">
        <LoadingState label="Loading repository context for AI Assistant..." />
      </div>
    );
  }

  if (repoQuery.isError || !repoQuery.data) {
    return (
      <div className="mx-auto max-w-7xl">
        <ErrorState
          title="Unable to load repository"
          description={repoQuery.error?.message ?? "Repository not found or inaccessible."}
          onRetry={() => void repoQuery.refetch()}
        />
      </div>
    );
  }

  const repo = repoQuery.data;
  const indexedChunks = ragQuery.data?.embeddingIndex?.indexedChunkCount ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header & Repository Context Indicator */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <Link
              href={`/repositories/${repo.id}`}
              className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Repository
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <FolderGit2 className="h-4 w-4 text-emerald-400" />
              <h2 className="text-base font-semibold text-foreground">{repo.name}</h2>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {repo.fullName} · {repo.defaultBranch}
              </Badge>
              <Badge
                variant={indexedChunks > 0 ? "default" : "warning"}
                className="font-mono text-[10px]"
              >
                {indexedChunks > 0 ? `${indexedChunks} indexed chunks` : "RAG index not built"}
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {indexedChunks === 0 && (
              <Button asChild variant="outline" size="sm">
                <Link href={`/ai-assistant?repoId=${encodeURIComponent(repo.id)}`}>
                  <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                  Build RAG Index
                </Link>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => void handleNewConversation()}
              disabled={createConversationMutation.isPending || repo.status !== "COMPLETED"}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              New Conversation
            </Button>
          </div>
        </CardContent>
      </Card>

      {repo.status !== "COMPLETED" && (
        <ErrorState
          title="Repository ingestion incomplete"
          description={`Repository status is ${repo.status}. Ingestion must complete before starting assistant conversations.`}
        />
      )}

      {/* Main 3-Column Responsive Workspace */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Conversations Sidebar */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Conversations</CardTitle>
            <CardDescription className="text-xs">
              Persisted repository sessions scoped to your account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {conversationsQuery.isLoading ? (
              <LoadingState label="Loading conversations..." />
            ) : conversationsQuery.isError ? (
              <ErrorState
                title="Failed to load history"
                description={conversationsQuery.error.message}
                onRetry={() => void conversationsQuery.refetch()}
              />
            ) : conversations.length === 0 ? (
              <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                No conversations yet. Ask a question or click New Conversation.
              </p>
            ) : (
              <div className="space-y-1.5">
                {conversations.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-start justify-between gap-2 rounded-md border p-2.5 text-xs transition-colors ${
                        isActive
                          ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                          : "border-border bg-[#070b12] text-muted-foreground hover:border-slate-700 hover:text-foreground"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedConversationId(conv.id);
                          setSelectedMessageId("");
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium text-foreground">{conv.title}</div>
                        <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                          <span>{conv.messageCount} msgs</span>
                          <span>·</span>
                          <span>{formatRelativeDate(conv.updatedAt)}</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${conv.title}`}
                        onClick={() => void handleDeleteConversation(conv.id)}
                        disabled={deleteConversationMutation.isPending}
                        className="rounded p-1 text-muted-foreground opacity-70 hover:bg-red-500/15 hover:text-red-300 group-hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Chat Panel */}
        <Card className="flex flex-col lg:col-span-6">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Bot className="h-4 w-4 text-cyan-400" />
                  <span>Agentic RAG Repository Assistant</span>
                </CardTitle>
                <CardDescription className="text-xs">
                  Evidence-evaluated answers with verified file paths and line citations.
                </CardDescription>
              </div>
              {conversationDetailQuery.data?.lastQuestionCategory && (
                <Badge variant="cyan" className="font-mono text-[10px]">
                  {conversationDetailQuery.data.lastQuestionCategory}
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
            {/* Message Timeline */}
            <div className="max-h-[540px] min-h-[320px] space-y-4 overflow-y-auto pr-1">
              {conversationDetailQuery.isLoading && activeConversationId ? (
                <LoadingState label="Loading conversation messages..." />
              ) : conversationDetailQuery.isError ? (
                <ErrorState
                  title="Unable to load messages"
                  description={conversationDetailQuery.error.message}
                  onRetry={() => void conversationDetailQuery.refetch()}
                />
              ) : messages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <EmptyState
                    icon={<Bot className="h-5 w-5" />}
                    title="Ask a repository-grounded question"
                    description="RepoSentinel classifies your question, retrieves AST + Qdrant evidence, evaluates sufficiency, and validates every citation before answering."
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {EXAMPLE_QUESTIONS.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => void submitQuestion(sample)}
                        disabled={sendMessage.isPending || repo.status !== "COMPLETED"}
                        className="rounded-md border border-border bg-[#070b12] p-2.5 text-left text-xs text-slate-300 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/5 hover:text-foreground"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === "USER";
                  return (
                    <div
                      key={msg.id}
                      onClick={() => {
                        if (!isUser) setSelectedMessageId(msg.id);
                      }}
                      className={`rounded-lg border p-3.5 text-xs ${
                        isUser
                          ? "ml-6 border-emerald-500/25 bg-emerald-500/5"
                          : `mr-2 cursor-pointer border-border bg-[#070b12] ${
                              activeCitedMessage?.id === msg.id ? "ring-1 ring-cyan-500/40" : ""
                            }`
                      }`}
                    >
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          {isUser ? (
                            <>
                              <UserIcon className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="font-semibold text-emerald-300">You</span>
                            </>
                          ) : (
                            <>
                              <Bot className="h-3.5 w-3.5 text-cyan-400" />
                              <span className="font-semibold text-cyan-300">Assistant</span>
                              {msg.abstained && (
                                <Badge variant="warning" className="text-[10px]">
                                  Insufficient Evidence · Abstained
                                </Badge>
                              )}
                              {msg.questionCategory && (
                                <Badge variant="secondary" className="text-[10px]">
                                  {msg.questionCategory}
                                </Badge>
                              )}
                            </>
                          )}
                        </div>
                        {!isUser && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {msg.provider ? `${msg.provider}/${msg.model ?? ""}` : "deterministic"}
                            {msg.fallbackUsed ? " (fallback)" : ""}
                            {msg.durationMs !== null
                              ? ` · ${(msg.durationMs / 1000).toFixed(2)}s`
                              : ""}
                            {msg.totalTokens !== null ? ` · ${msg.totalTokens} tok` : ""}
                          </span>
                        )}
                      </div>

                      {msg.abstained && (
                        <div className="mb-2 flex items-start gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            The assistant abstained rather than fabricating unverified repository
                            claims.
                          </span>
                        </div>
                      )}

                      <div className="whitespace-pre-wrap leading-relaxed text-slate-200">
                        {msg.content}
                      </div>

                      {!isUser && msg.citations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                          {msg.citations.map((cit) => (
                            <CitationChip key={cit.id} citation={cit} repositoryId={repositoryId} />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {sendMessage.isPending && (
                <div className="flex items-center justify-between gap-3 rounded-md border border-cyan-500/30 bg-cyan-500/10 p-3 text-xs text-cyan-200">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                    <span>{sendMessage.workflowStage ?? "Running agentic RAG workflow..."}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => sendMessage.cancel()}
                    className="h-7 text-[11px]"
                  >
                    <Square className="h-3 w-3" />
                    Cancel
                  </Button>
                </div>
              )}
            </div>

            {actionError && (
              <div className="flex flex-col gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
                {lastFailedQuestion && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void submitQuestion(lastFailedQuestion)}
                    className="shrink-0"
                  >
                    Retry
                  </Button>
                )}
              </div>
            )}

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQuestion(questionInput);
              }}
              className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row"
            >
              <textarea
                aria-label="Ask a question about this repository"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitQuestion(questionInput);
                  }
                }}
                rows={2}
                disabled={sendMessage.isPending || repo.status !== "COMPLETED"}
                placeholder="Ask about authentication, module dependencies, specific symbols, or security risks..."
                className="flex-1 resize-none rounded-md border border-input bg-[#070b12] px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              <Button
                type="submit"
                disabled={
                  !questionInput.trim() || sendMessage.isPending || repo.status !== "COMPLETED"
                }
                className="sm:self-end"
              >
                <Send className="h-3.5 w-3.5" />
                Ask
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Source Citations Panel */}
        <Card className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileCode2 className="h-4 w-4 text-emerald-400" />
              <span>Validated Citations</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Server-verified files &amp; line ranges backing the selected response.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {!activeCitedMessage ? (
              <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                Citations for the active assistant answer will appear here.
              </p>
            ) : activeCitedMessage.citations.length === 0 ? (
              <p className="rounded-md border border-border bg-[#070b12] p-3 text-xs text-muted-foreground">
                {activeCitedMessage.abstained
                  ? "No citations attached because the assistant abstained due to insufficient repository evidence."
                  : "No validated citations attached to this response."}
              </p>
            ) : (
              activeCitedMessage.citations.map((cit) => {
                const fileHref = cit.fileId
                  ? `/code-intelligence?repoId=${encodeURIComponent(repositoryId)}&fileId=${encodeURIComponent(cit.fileId)}&tab=file`
                  : `/code-intelligence?repoId=${encodeURIComponent(repositoryId)}`;

                return (
                  <div
                    key={cit.id}
                    className="space-y-1.5 rounded-md border border-border bg-[#070b12] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="default" className="font-mono text-[10px]">
                        {cit.evidenceId}
                      </Badge>
                      {cit.retrievalMethod && (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {cit.retrievalMethod}
                        </Badge>
                      )}
                    </div>
                    <div className="break-all font-mono text-[11px] text-cyan-300">
                      {cit.relativePath}:{cit.startLine}-{cit.endLine}
                    </div>
                    {cit.qualifiedName && (
                      <div className="truncate font-mono text-[11px] text-slate-300">
                        Symbol: {cit.qualifiedName}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 font-mono text-[10px] text-muted-foreground">
                      <span>{cit.language ?? "Source"}</span>
                      <Link
                        href={fileHref}
                        className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                      >
                        Inspect File
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
