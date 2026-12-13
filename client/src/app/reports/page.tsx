import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { ReportsDashboard } from "@/features/reports/reports-dashboard";

export default function ReportsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-4xl">
          <LoadingState label="Loading Technical Reports Console..." />
        </div>
      }
    >
      <ReportsDashboard />
    </React.Suspense>
  );
}
