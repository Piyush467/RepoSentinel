import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { CodeIntelligenceDashboard } from "@/features/code-intelligence/code-intelligence-dashboard";

export default function CodeIntelligencePage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading Code Intelligence workspace..." />
        </div>
      }
    >
      <CodeIntelligenceDashboard />
    </React.Suspense>
  );
}
