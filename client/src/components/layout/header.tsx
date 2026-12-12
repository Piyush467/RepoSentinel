"use client";

import { usePathname } from "next/navigation";
import { APP_NAVIGATION_ITEMS } from "@reposentinel/shared";
import { LogOut, Menu, RefreshCw, User as UserIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useHealthCheck } from "@/hooks/use-health-check";

interface HeaderProps {
  onOpenMobileMenu: () => void;
}

export function Header({ onOpenMobileMenu }: HeaderProps) {
  const pathname = usePathname();
  const currentNav =
    APP_NAVIGATION_ITEMS.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
    ) ?? APP_NAVIGATION_ITEMS[0];

  const { user, logout, isLoggingOut } = useAuth();
  const { data, isLoading, isError, isFetching, refetch } = useHealthCheck();

  let statusBadge: React.ReactNode;
  if (isLoading) {
    statusBadge = <Badge variant="secondary">API: checking…</Badge>;
  } else if (isError || !data) {
    statusBadge = <Badge variant="destructive">API: offline</Badge>;
  } else if (data.services.database === "connected") {
    statusBadge = <Badge variant="default">API: healthy · DB connected</Badge>;
  } else {
    statusBadge = <Badge variant="warning">API: degraded · DB disconnected</Badge>;
  }

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-[#080d16]/90 px-4 backdrop-blur-md sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-md border border-border bg-card p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="hidden font-mono text-xs text-muted-foreground sm:inline">
            reposentinel /
          </span>
          <h1 className="truncate text-sm font-semibold text-foreground">
            {currentNav?.label ?? "Overview"}
          </h1>
          {currentNav && currentNav.phase !== "Phase 1" && (
            <Badge variant="cyan" className="hidden sm:inline-flex">
              {currentNav.phase}
            </Badge>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden md:flex items-center gap-2">{statusBadge}</div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => {
            void refetch();
          }}
          disabled={isFetching}
          title="Refresh backend health check"
          aria-label="Refresh backend health check"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
        </Button>

        {user && (
          <div className="flex items-center gap-2 border-l border-border pl-2">
            <div className="hidden sm:flex items-center gap-1.5 rounded-md border border-border bg-card/80 px-2.5 py-1 text-xs">
              <UserIcon className="h-3.5 w-3.5 text-emerald-400" />
              <span className="max-w-[120px] truncate font-medium text-foreground">
                {user.name}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">{user.role}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void logout();
              }}
              disabled={isLoggingOut}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isLoggingOut ? "Signing out..." : "Logout"}</span>
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
