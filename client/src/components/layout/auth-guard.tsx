"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { useAuth } from "@/components/providers/auth-provider";

function SessionCheckScreen({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center">
      <LogoMark className="h-11 w-11 animate-pulse" />
      <p className="mt-4 text-[13px] text-muted-foreground">{message}</p>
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
    return <SessionCheckScreen message="Loading your workspace…" />;
  }

  if (!isAuthenticated) {
    return <SessionCheckScreen message="Taking you to sign in…" />;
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
    return <SessionCheckScreen message="One moment…" />;
  }

  if (isAuthenticated) {
    return <SessionCheckScreen message="Opening your workspace…" />;
  }

  return <>{children}</>;
}
