"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PublicUser } from "@reposentinel/shared";
import { fetchCurrentUser, logoutAccount } from "@/lib/api-client";

export const AUTH_ME_QUERY_KEY = ["auth", "me"] as const;

interface AuthContextValue {
  user: PublicUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isError: boolean;
  error: Error | null;
  isLoggingOut: boolean;
  setAuthenticatedUser: (user: PublicUser | null) => void;
  logout: () => Promise<void>;
  refetchSession: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const sessionQuery = useQuery({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: ({ signal }) => fetchCurrentUser(signal),
    retry: false,
    staleTime: 60_000,
  });

  const logoutMutation = useMutation({
    mutationFn: logoutAccount,
    onSettled: () => {
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, null);
      router.replace("/login");
    },
  });

  const setAuthenticatedUser = React.useCallback(
    (nextUser: PublicUser | null) => {
      queryClient.setQueryData(AUTH_ME_QUERY_KEY, nextUser);
    },
    [queryClient],
  );

  const logout = React.useCallback(async () => {
    await logoutMutation.mutateAsync();
  }, [logoutMutation]);

  const refetchSession = React.useCallback(async () => {
    await sessionQuery.refetch();
  }, [sessionQuery]);

  const user = sessionQuery.data ?? null;

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading: sessionQuery.isLoading,
      isAuthenticated: Boolean(user),
      isError: sessionQuery.isError,
      error: sessionQuery.error,
      isLoggingOut: logoutMutation.isPending,
      setAuthenticatedUser,
      logout,
      refetchSession,
    }),
    [
      user,
      sessionQuery.isLoading,
      sessionQuery.isError,
      sessionQuery.error,
      logoutMutation.isPending,
      setAuthenticatedUser,
      logout,
      refetchSession,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
