"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ProtectedRouteGuard, PublicOnlyRouteGuard } from "./auth-guard";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

const PUBLIC_AUTH_ROUTES = new Set(["/login", "/register"]);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  if (PUBLIC_AUTH_ROUTES.has(pathname)) {
    return <PublicOnlyRouteGuard>{children}</PublicOnlyRouteGuard>;
  }

  return (
    <ProtectedRouteGuard>
      <div className="min-h-screen bg-background text-foreground">
        <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
        <div className="flex min-h-screen flex-col lg:pl-64">
          <Header onOpenMobileMenu={() => setMobileOpen(true)} />
          <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8">{children}</main>
        </div>
      </div>
    </ProtectedRouteGuard>
  );
}
