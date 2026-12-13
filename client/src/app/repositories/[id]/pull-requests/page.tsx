import { RepositoryPullRequestsView } from "@/features/github/repository-pull-requests-view";

export default async function RepositoryPullRequestsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RepositoryPullRequestsView repositoryId={id} />;
}
