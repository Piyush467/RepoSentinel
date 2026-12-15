"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAVIGATION_ITEMS, type NavItemId } from "@reposentinel/shared";
import { LogOut, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { useAuth } from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { NavIcon } from "./nav-icons";

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS: ReadonlyArray<{ label?: string; ids: NavItemId[] }> = [
  { ids: ["overview", "repositories", "dashboard"] },
  {
    label: "Analyse",
    ids: [
      "code-intelligence",
      "ai-assistant",
      "security",
      "code-quality",
      "code-review",
      "impact-analysis",
    ],
  },
  { label: "Workspace", ids: ["reports", "settings", "developer-setup"] },
];

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const pathname = usePathname();
  const { user, logout, isLoggingOut } = useAuth();

  const navContent = (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <Link href="/" onClick={onCloseMobile} className="rounded-lg">
          <Logo />
        </Link>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Primary navigation">
        {NAV_GROUPS.map((group, index) => (
          <div key={group.label ?? index}>
            {group.label && (
              <div className="px-3 pb-1.5 text-xs font-semibold text-muted-foreground/80">
                {group.label}
              </div>
            )}
            <ul className="space-y-0.5">
              {group.ids.map((id) => {
                const item = APP_NAVIGATION_ITEMS.find((entry) => entry.id === id);
                if (!item) return null;
                const isActive =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={onCloseMobile}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgb(17_20_28/0.08),0_0_0_1px_var(--border)]"
                          : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                      )}
                    >
                      <NavIcon
                        id={item.id}
                        className={cn("h-4 w-4 shrink-0", isActive && "text-primary")}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {user && (
        <div className="flex shrink-0 items-center gap-3 px-4 py-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-white">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold">{user.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              void logout();
            }}
            disabled={isLoggingOut}
            className="rounded-lg p-2 text-muted-foreground hover:bg-card hover:text-foreground disabled:opacity-50"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-60">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-foreground/30 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 max-w-[80vw] shadow-2xl">{navContent}</aside>
        </div>
      )}
    </>
  );
}
