"use client";

import { ErrorState } from "@/components/layout/state-views";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-4xl">
      <ErrorState
        title="Application view error"
        description={error.message || "An unexpected client rendering error occurred."}
        onRetry={reset}
      />
    </div>
  );
}
