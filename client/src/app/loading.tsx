import { LoadingState } from "@/components/layout/state-views";

export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl">
      <LoadingState label="Loading RepoSentinel view..." />
    </div>
  );
}
