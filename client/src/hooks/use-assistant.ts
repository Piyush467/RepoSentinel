"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateConversationInput, SendAssistantMessageInput } from "@reposentinel/shared";
import {
  createRepositoryConversation,
  deleteRepositoryConversation,
  fetchRepositoryConversationDetail,
  fetchRepositoryConversations,
  sendRepositoryAssistantMessageStream,
} from "@/lib/api-client";

export const ASSISTANT_QUERY_KEY = ["assistant"] as const;

export function useRepositoryConversationsQuery(repositoryId: string, enabled = true) {
  return useQuery({
    queryKey: [...ASSISTANT_QUERY_KEY, "conversations", repositoryId],
    queryFn: ({ signal }) => fetchRepositoryConversations(repositoryId, signal),
    enabled: Boolean(repositoryId) && enabled,
  });
}

export function useConversationDetailQuery(
  repositoryId: string,
  conversationId: string,
  enabled = true,
) {
  return useQuery({
    queryKey: [...ASSISTANT_QUERY_KEY, "conversation", repositoryId, conversationId],
    queryFn: ({ signal }) =>
      fetchRepositoryConversationDetail(repositoryId, conversationId, signal),
    enabled: Boolean(repositoryId) && Boolean(conversationId) && enabled,
  });
}

export function useCreateConversationMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateConversationInput = {}) =>
      createRepositoryConversation(repositoryId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...ASSISTANT_QUERY_KEY, "conversations", repositoryId],
      });
    },
  });
}

export function useDeleteConversationMutation(repositoryId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (conversationId: string) =>
      deleteRepositoryConversation(repositoryId, conversationId),
    onSuccess: (_res, conversationId) => {
      void queryClient.invalidateQueries({
        queryKey: [...ASSISTANT_QUERY_KEY, "conversations", repositoryId],
      });
      void queryClient.removeQueries({
        queryKey: [...ASSISTANT_QUERY_KEY, "conversation", repositoryId, conversationId],
      });
    },
  });
}

export function useSendAssistantMessageStream(repositoryId: string) {
  const queryClient = useQueryClient();
  const [workflowStage, setWorkflowStage] = React.useState<string | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const mutation = useMutation({
    mutationFn: async (params: { conversationId: string; input: SendAssistantMessageInput }) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setWorkflowStage("Starting agentic RAG workflow...");

      try {
        return await sendRepositoryAssistantMessageStream(
          repositoryId,
          params.conversationId,
          params.input,
          {
            signal: controller.signal,
            onStatus: (ev) => {
              setWorkflowStage(ev.stage);
            },
          },
        );
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setWorkflowStage(null);
      }
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: [...ASSISTANT_QUERY_KEY, "conversations", repositoryId],
      });
      void queryClient.invalidateQueries({
        queryKey: [...ASSISTANT_QUERY_KEY, "conversation", repositoryId, variables.conversationId],
      });
    },
  });

  const cancel = React.useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setWorkflowStage(null);
  }, []);

  return {
    ...mutation,
    workflowStage,
    cancel,
  };
}
