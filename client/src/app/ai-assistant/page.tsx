import * as React from "react";
import { LoadingState } from "@/components/layout/state-views";
import { RagSearchDashboard } from "@/features/rag/rag-search-dashboard";

export default function AiAssistantPage() {
  return (
    <React.Suspense
      fallback={
        <div className="mx-auto max-w-6xl">
          <LoadingState label="Loading RAG Indexing & Repository Search workspace..." />
        </div>
      }
    >
      <RagSearchDashboard />
    </React.Suspense>
  );
}
