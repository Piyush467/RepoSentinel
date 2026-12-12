"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Terminal } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";

function SessionCheckScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
        <Terminal className="h-5 w-5 animate-pulse" />
      </div>
      <p className="mt-3 font-mono text-xs text-muted-foreground">{message}</p>
    </div>
  );
}

export function ProtectedRouteGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  React.useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return <SessionCheckScreen message="Verifying active session..." />;
  }

  if (!isAuthenticated) {
    return <SessionCheckScreen message="Redirecting to sign in..." />;
  }

  return <>{children}</>;
}

export function PublicOnlyRouteGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();

  React.useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace("/");
    }
  }, [isAuthenticated, isLoading, router]);

  if (isLoading) {
    return <SessionCheckScreen message="Checking session..." />;
  }

  if (isAuthenticated) {
    return <SessionCheckScreen message="Redirecting to workspace..." />;
  }

  return <>{children}</>;
}
