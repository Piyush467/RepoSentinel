import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { CodeReviewDashboard } from "@/features/code-review/code-review-dashboard";

export default function CodeReviewPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading review…" />
        </div>
      }
    >
      <CodeReviewDashboard initialTab="overview" />
    </React.Suspense>
  );
}
