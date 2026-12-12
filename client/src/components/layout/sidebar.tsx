"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAVIGATION_ITEMS } from "@reposentinel/shared";
import { Terminal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NavIcon } from "./nav-icons";

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();

  const navContent = (
    <div className="flex h-full flex-col bg-[#090e17] border-r border-border">
      <div className="flex h-14 items-center justify-between px-4 border-b border-border">
        <Link
          href="/"
          onClick={onCloseMobile}
          className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Terminal className="h-4 w-4" />
          </span>
          <span className="flex flex-col leading-none">
            <span>RepoSentinel</span>
            <span className="mt-0.5 font-mono text-[10px] font-normal text-muted-foreground">
              v0.1.0 · foundation
            </span>
          </span>
        </Link>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="px-2 pb-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
          Platform Modules
        </div>
        <nav className="space-y-0.5" aria-label="Primary navigation">
          {APP_NAVIGATION_ITEMS.map((item) => {
            const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={onCloseMobile}
                className={cn(
                  "group flex items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                  isActive
                    ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/25"
                    : "text-muted-foreground border border-transparent hover:bg-secondary/70 hover:text-foreground",
                )}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <NavIcon
                    id={item.id}
                    className={cn(
                      "h-4 w-4 shrink-0",
                      isActive
                        ? "text-emerald-400"
                        : "text-muted-foreground group-hover:text-foreground",
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.phase !== "Phase 1" && (
                  <span className="ml-2 shrink-0 rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                    {item.phase.replace("Phase ", "P")}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border p-3">
        <div className="rounded-md border border-border bg-card/60 px-2.5 py-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono text-muted-foreground">Stack Target</span>
            <span className="font-mono text-cyan-400">Part 1</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
            Monorepo shell, PostgreSQL, Redis, and Qdrant runtime.
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
}
