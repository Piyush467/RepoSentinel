import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { CodeReviewDashboard } from "@/features/code-review/code-review-dashboard";

export default async function RepositoryCodeReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading AI Code Review & Change Impact workspace..." />
        </div>
      }
    >
      <CodeReviewDashboard repositoryId={id} />
    </React.Suspense>
  );
}
