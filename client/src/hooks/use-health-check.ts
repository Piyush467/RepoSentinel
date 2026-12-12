"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchApiHealth } from "@/lib/api-client";

export const HEALTH_QUERY_KEY = ["api", "health"] as const;

export function useHealthCheck() {
  return useQuery({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: ({ signal }) => fetchApiHealth(signal),
    refetchInterval: 30_000,
    retry: 1,
  });
}
