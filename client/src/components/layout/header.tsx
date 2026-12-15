"use client";

import Link from "next/link";
import { Menu } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { useHealthCheck } from "@/hooks/use-health-check";

interface HeaderProps {
  onOpenMobileMenu: () => void;
}

/** Mobile top bar, plus a warning strip only when the service is actually unhealthy. */
export function Header({ onOpenMobileMenu }: HeaderProps) {
  const { data, isLoading, isError } = useHealthCheck();

  let problem: string | null = null;
  if (!isLoading) {
    if (isError || !data) problem = "Can't reach the RepoSentinel server.";
    else if (data.services.database !== "connected") problem = "The database is disconnected.";
  }

  return (
    <>
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur-md lg:hidden">
        <Link href="/">
          <Logo />
        </Link>
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg border border-border bg-card p-2"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>
      </header>
      {problem && (
        <p
          role="alert"
          className="bg-danger px-4 py-2 text-center text-[13px] font-medium text-destructive-foreground"
        >
          {problem}
        </p>
      )}
    </>
  );
}
