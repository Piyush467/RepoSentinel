"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { LandingPage } from "@/features/marketing/landing-page";
import { useAuth } from "@/components/providers/auth-provider";
import { ProtectedRouteGuard, PublicOnlyRouteGuard } from "./auth-guard";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

const PUBLIC_AUTH_ROUTES = new Set(["/login", "/register"]);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLoading } = useAuth();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  if (PUBLIC_AUTH_ROUTES.has(pathname)) {
    return <PublicOnlyRouteGuard>{children}</PublicOnlyRouteGuard>;
  }

  // Signed-out visitors get the public site at the root instead of a redirect to login.
  if (pathname === "/" && !isLoading && !isAuthenticated) {
    return <LandingPage />;
  }

  return (
    <ProtectedRouteGuard>
      <div className="min-h-screen lg:pl-60">
        <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
        <Header onOpenMobileMenu={() => setMobileOpen(true)} />
        <div className="lg:py-2 lg:pr-2">
          <main className="min-h-[calc(100vh-3.5rem)] border-border bg-card px-4 py-6 sm:px-8 lg:min-h-[calc(100vh-1rem)] lg:rounded-2xl lg:border lg:px-10 lg:py-8">
            {children}
          </main>
        </div>
      </div>
    </ProtectedRouteGuard>
  );
}
