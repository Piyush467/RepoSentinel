import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { CodeQualityDashboard } from "@/features/security/code-quality-dashboard";

export default function CodeQualityPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading Code Quality metrics dashboard..." />
        </div>
      }
    >
      <CodeQualityDashboard />
    </React.Suspense>
  );
}
