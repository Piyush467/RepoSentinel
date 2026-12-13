"use client";

import * as React from "react";
import { BarChart3, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SecurityAnalyticsDashboard } from "@/features/analytics/security-analytics-dashboard";
import { SecurityDashboard } from "@/features/security/security-dashboard";

export function SecurityHubView() {
  const [mode, setMode] = React.useState<"analytics" | "scanner">("analytics");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <Badge variant="cyan" className="font-mono text-[10px]">
            PART 5 &amp; PART 10 · SECURITY POSTURE
          </Badge>
          <h1 className="mt-1 text-xl font-semibold text-foreground">
            Security Analytics &amp; Scanner Triage
          </h1>
        </div>
        <div className="inline-flex rounded-md border border-border bg-secondary/30 p-0.5">
          <Button
            type="button"
            size="sm"
            variant={mode === "analytics" ? "default" : "ghost"}
            onClick={() => setMode("analytics")}
            className="h-8 gap-1.5 text-xs"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Security Analytics
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "scanner" ? "default" : "ghost"}
            onClick={() => setMode("scanner")}
            className="h-8 gap-1.5 text-xs"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Repository Scanner &amp; Triage
          </Button>
        </div>
      </div>

      {mode === "analytics" ? <SecurityAnalyticsDashboard /> : <SecurityDashboard />}
    </div>
  );
}
