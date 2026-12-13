"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchAiHealth } from "@/lib/api-client";

export const AI_HEALTH_QUERY_KEY = ["ai", "health"] as const;

export function useAiHealth(enabled = true) {
  return useQuery({
    queryKey: AI_HEALTH_QUERY_KEY,
    queryFn: ({ signal }) => fetchAiHealth(signal),
    enabled,
    retry: 1,
  });
}
