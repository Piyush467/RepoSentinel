import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { SecurityHubView } from "@/features/analytics/security-hub-view";

export default function SecurityPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading security…" />
        </div>
      }
    >
      <SecurityHubView />
    </React.Suspense>
  );
}
