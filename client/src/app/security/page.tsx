import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { SecurityDashboard } from "@/features/security/security-dashboard";

export default function SecurityPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading Security Intelligence dashboard..." />
        </div>
      }
    >
      <SecurityDashboard />
    </React.Suspense>
  );
}
