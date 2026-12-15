"use client";

import { PageHeader } from "@/components/layout/page-header";
import * as React from "react";
import { SecurityAnalyticsDashboard } from "@/features/analytics/security-analytics-dashboard";
import { SecurityDashboard } from "@/features/security/security-dashboard";

export function SecurityHubView() {
  const [mode, setMode] = React.useState<"analytics" | "scanner">("analytics");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Security"
        description="Vulnerabilities, leaked secrets and risky dependencies."
        actions={
          <div className="flex rounded-xl bg-muted p-1">
            {(
              [
                ["analytics", "Overview"],
                ["scanner", "Findings"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => setMode(id)}
                className={`cursor-pointer rounded-lg px-4 py-2 text-[13px] font-semibold ${
                  mode === id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {mode === "analytics" ? <SecurityAnalyticsDashboard /> : <SecurityDashboard />}
    </div>
  );
}
